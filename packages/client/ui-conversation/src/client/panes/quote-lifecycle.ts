import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import { formatQuoteText } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { readQuoteRecords, saveQuoteRecord, type QuoteLink, type QuoteRecord } from './quote-links.ts'

/** Only accepted links participate in highlights, navigation and the project graph. */
export interface QuoteState {
  quotes: readonly QuoteLink[]
  pendingQuotes: readonly QuoteLink[]
  unlinkedChildren: readonly SessionId[]
}

/** A prepared ordinary prompt, associated with its exact source and subsequent Host acceptance. */
export interface QuotedSubmission {
  text: string
  started: (requestId: string) => void
  accepted(): void
  failed(): void
}

function legacyQuestion(text: string, excerpt: string): boolean {
  const quote = formatQuoteText(excerpt)
  const message = text.trim()
  return message !== quote.trim() && ('\n\n' + message + '\n\n').includes('\n\n' + quote + '\n\n')
}

interface HistoryEvent { readonly seq: number; readonly type: string; readonly data: unknown }

/** Passive Session history. A page read never opens or activates the Session. */
export type QuoteHistory = (id: SessionId, before: number | undefined, signal: AbortSignal) =>
Promise<{ readonly records: readonly { readonly event: HistoryEvent }[]; readonly hasMore: boolean }>

function fields(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : undefined
}

function matchesMessage(record: Exclude<QuoteRecord, { state: 'dismissed' }>, data: unknown): boolean {
  const message = fields(data)
  const source = fields(message?.source)
  if (!message || source?.kind !== 'user') return false
  if (record.state === 'pending') return typeof source.rpcId === 'string' && record.requestIds?.includes(source.rpcId) === true
  if (!Array.isArray(message.content)) return false
  const text = message.content.map((part: unknown) => {
    const block = fields(part)
    return block?.type === 'text' && typeof block.text === 'string' ? block.text : ''
  }).join('')
  return legacyQuestion(text, record.link.text)
}

/** Excerpt transactions are scoped to their child Session, independent of which panes are open. */
export class SideQuotes {
  private readonly records = new Map<SessionId, QuoteRecord>()
  private checked = new WeakMap<QuoteRecord, number>()
  private readonly lifetime = new AbortController()
  private history: QuoteHistory | undefined
  private verifying = false
  private readonly unsubscribe: () => void
  private disposed = false
  private readonly inFlight = new Set<SessionId>()

  constructor(private readonly sessions: Pick<ISessions, 'list'>, private readonly storage: () => Storage,
    private readonly publish: (state: QuoteState) => void, private readonly storageError: () => void) {
    try {
      for (const [id, record] of readQuoteRecords(storage())) {
        this.records.set(id, record)
      }
    } catch { storageError() }
    this.notify()
    this.unsubscribe = sessions.list.subscribe(() => { this.restore() })
  }

  /**
   * Recheck historical links when a passive history provider becomes available.
   * @param history - reader bound to the currently mounted session service.
   */
  setHistory(history: QuoteHistory | undefined): void {
    this.history = history
    this.checked = new WeakMap()
    this.restore()
  }

  /**
   * Retain a draft until the Host accepts the user's question.
   * @param link - the selected source and the newly forked Session.
   */
  stage(link: QuoteLink): void { this.save(link.child, { state: 'pending', link }) }

  /**
   * Drop the excerpt and suppress the underlying fork's automatic graph edge.
   * @param id - receiving Session.
   */
  clear(id: SessionId): void {
    const record = this.records.get(id)
    if (!record || record.state === 'confirmed' || record.state === 'dismissed' || this.inFlight.has(id)) return
    this.save(id, { state: 'dismissed', child: id })
  }

  /**
   * Bind an actual question to its original selection.
   * @param id - receiving Session.
   * @param text - serialized ordinary input.
   * @returns the quoted prompt with its Host admission callbacks, if one is pending.
   */
  prepare(id: SessionId, text: string): QuotedSubmission | undefined {
    const original = this.records.get(id)
    if (!text.trim() || original === undefined || original.state === 'confirmed' || original.state === 'dismissed') return undefined
    const { link } = original
    const legacy = original.state !== 'pending' || original.inline === true
    // Older versions placed the quote in the editable draft. Preserve it once, only when the user actually sends it.
    if (legacy && !legacyQuestion(text, link.text)) return undefined
    let owned = original
    this.inFlight.add(id)
    return {
      text: legacy ? text : formatQuoteText(link.text) + '\n\n' + text,
      started: (requestId) => {
        if (this.records.get(id) !== owned) return
        const previous = owned.state === 'pending' ? owned.requestIds ?? [] : []
        owned = { state: 'pending', link, requestIds: [...new Set([...previous, requestId])], ...(legacy ? { inline: true } : {}) }
        this.save(id, owned)
      },
      accepted: () => {
        this.inFlight.delete(id)
        if (this.records.get(id) === owned) this.save(id, { state: 'confirmed', link })
      },
      failed: () => {
        this.inFlight.delete(id)
        // A failed transport can still have reached the Host. Only matching durable request ids prove that.
        this.restore()
      },
    }
  }

  /** End catalog observation and prevent late history reads from rewriting newer state. */
  dispose(): void {
    this.disposed = true
    this.unsubscribe()
    this.lifetime.abort()
  }

  private save(id: SessionId, record: QuoteRecord): void {
    if (this.disposed) return
    this.records.set(id, record)
    try { saveQuoteRecord(this.storage(), record) } catch { this.storageError() }
    this.notify()
  }

  private notify(): void {
    const quotes: QuoteLink[] = [], pendingQuotes: QuoteLink[] = [], unlinkedChildren: SessionId[] = []
    for (const [id, record] of this.records) {
      if (record.state === 'confirmed') quotes.push(record.link)
      else {
        unlinkedChildren.push(id)
        if (record.state === 'pending' && !record.inline) pendingQuotes.push(record.link)
      }
    }
    this.publish({ quotes, pendingQuotes, unlinkedChildren })
  }

  private restore(): void {
    if (this.verifying || this.disposed || !this.history) return
    const catalog = this.sessions.list.getSnapshot()
    for (const [id, record] of this.records) {
      if (record.state !== 'legacy' && !(record.state === 'pending' && record.requestIds?.length)) continue
      const row = catalog.byId[id]
      if (!row || this.inFlight.has(id) || this.checked.get(record) === row.updatedAt) continue
      this.checked.set(record, row.updatedAt)
      this.verifying = true
      void this.verify(id, record, this.history).finally(() => { this.verifying = false; this.restore() })
      return
    }
  }

  private async verify(id: SessionId, record: Exclude<QuoteRecord, { state: 'dismissed' }>, history: QuoteHistory): Promise<void> {
    try {
      const accepted = await this.search(history, id, record.link.seq, (event) => {
        if (event.type === 'user/message') return matchesMessage(record, event.data)
        const inserted = event.type === 'agent/inbox/spliced' ? fields(event.data)?.inserted : undefined
        return Array.isArray(inserted) && inserted.some(message => matchesMessage(record, message))
      })
      if (this.disposed || history !== this.history || this.records.get(id) !== record || this.inFlight.has(id)) return
      if (accepted) this.records.set(id, { state: 'confirmed', link: record.link })
      else if (record.state === 'legacy') this.records.set(id, { state: 'legacy-draft', link: record.link })
      this.notify()
    } catch { /* Offline history can be checked again when the Session changes or the app reopens. */ }
  }

  /**
   * Read only enough history to locate an inherited selection in an older side chat.
   * @param id - the Session in which the excerpt was originally selected.
   * @param seq - source message sequence number.
   * @returns whether a later fork marker identifies the text as inherited.
   */
  async inherited(id: SessionId, seq: number): Promise<boolean> {
    return this.history ? this.search(this.history, id, seq, event => event.type === 'session/end-seed'
      && fields(event.data)?.inherited === true) : false
  }

  private async search(history: QuoteHistory, id: SessionId, cut: number, matches: (event: HistoryEvent) => boolean): Promise<boolean> {
    let before: number | undefined
    while (!this.disposed) {
      const page = await history(id, before, this.lifetime.signal)
      if (page.records.some(({ event }) => event.seq > cut && matches(event))) return true
      const first = page.records[0]?.event.seq
      if (!page.hasMore || first === undefined || first <= cut + 1 || (before !== undefined && first >= before)) break
      before = first
    }
    return false
  }
}
