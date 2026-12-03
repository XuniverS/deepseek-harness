/** Locally persisted links from an exact transcript excerpt to its derived Session. */
import { SessionId } from '@deepseek-ai/dsh-session/types'

/** UTF-16 offsets into one rendered text source of one committed message. */
export interface QuoteAnchor {
  readonly seq: number
  readonly turn: number
  readonly source: number
  /** Stable ordinal among reply blocks or reasoning disclosures, when captured by a multi-column client. */
  readonly region?: { readonly kind: 'reply' | 'reasoning'; readonly index: number }
  readonly start: number
  readonly end: number
  readonly raw: string
  readonly text: string
}

/** A project edge identified by its child Session. */
export interface QuoteLink extends QuoteAnchor {
  readonly parent: SessionId
  readonly child: SessionId
}

const PREFIX = 'dsh.side-chat.quotes.v1.'

/** Old records need proof of a child prompt because earlier builds saved links on selection. */
export type QuoteRecord =
  | { readonly state: 'legacy' | 'legacy-draft' | 'confirmed'; readonly link: QuoteLink }
  | { readonly state: 'pending'; readonly link: QuoteLink; readonly requestIds?: readonly string[]; readonly inline?: true }
  | { readonly state: 'dismissed'; readonly child: SessionId }

/**
 * Decode a local edge record without allowing corrupted offsets to mark other text.
 * @param value - untrusted stored record.
 * @returns the validated edge or undefined.
 */
export function decodeQuoteLink(value: unknown): QuoteLink | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const row = value as Record<string, unknown>
  const pos = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
  const { seq, turn, source, start, end, raw, text, parent, child } = row
  if (!pos(seq) || !pos(turn) || !pos(source) || !pos(start) || !pos(end) || end <= start
    || typeof raw !== 'string' || raw.length !== end - start || raw.length > 16_384
    || typeof text !== 'string' || text.trim() === '' || text.length > 16_384
    || typeof parent !== 'string' || parent.trim() === '' || typeof child !== 'string' || child.trim() === '' || parent === child) return undefined
  const edge = { seq, turn, source, start, end, raw, text, parent: SessionId(parent), child: SessionId(child) }
  const region = row.region
  if (region === undefined) return edge
  if (typeof region !== 'object' || region === null || !('kind' in region) || !('index' in region)
    || (region.kind !== 'reply' && region.kind !== 'reasoning') || !pos(region.index)) return undefined
  return { ...edge, region: { kind: region.kind, index: region.index } }
}

/**
 * Load links and draft source locations from the same per-child key so promotion is atomic.
 * @param storage - profile storage.
 * @returns valid, uniquely addressed records.
 */
export function readQuoteRecords(storage: Storage): Map<SessionId, QuoteRecord> {
  const records = new Map<SessionId, QuoteRecord>()
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index)
    if (key === null || !key.startsWith(PREFIX)) continue
    let value: unknown
    try { value = JSON.parse(storage.getItem(key) ?? 'null') }
    catch { continue }
    if (typeof value !== 'object' || value === null) continue
    const state = 'state' in value ? value.state : 'legacy'
    if (state === 'dismissed') {
      if ('child' in value && typeof value.child === 'string' && value.child.trim() !== '' && key === PREFIX + value.child) {
        const child = SessionId(value.child)
        records.set(child, { state, child })
      }
      continue
    }
    const link = decodeQuoteLink(value)
    if (link === undefined || key !== PREFIX + link.child) continue
    if (state === 'confirmed' || state === 'legacy' || state === 'legacy-draft') records.set(link.child, { state, link })
    if (state === 'pending') {
      const ids = 'requestIds' in value && Array.isArray(value.requestIds)
        ? value.requestIds.filter((id): id is string => typeof id === 'string' && id.length > 0) : []
      records.set(link.child, { state, link, ...(ids.length > 0 ? { requestIds: ids } : {}),
        ...('inline' in value && value.inline === true ? { inline: true } : {}) })
    }
  }
  return records
}

/**
 * Replace one child record without rewriting other conversations.
 * @param storage - profile storage.
 * @param record - pending selection, accepted excerpt or discarded draft marker.
 */
export function saveQuoteRecord(storage: Storage, record: QuoteRecord): void {
  const value = record.state === 'dismissed' ? record : { ...record.link, state: record.state,
    ...(record.state === 'pending' ? { requestIds: record.requestIds, inline: record.inline } : {}) }
  storage.setItem(PREFIX + value.child, JSON.stringify(value))
}
