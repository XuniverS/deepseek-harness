/**
 * Side-pane deck state: the conversations displayed beside the leftmost main
 * conversation. A side pane is a forked child of the conversation it was
 * started from — it inherits that conversation's context, so the two are
 * linked forward (derive) and backward (origin) in the project graph.
 */
import { createSnapshotStore, type ObservableSnapshot, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ISessions, SessionReference } from '@deepseek-ai/dsh-api-session-controller/client'
import { SessionSeq, type SessionId } from '@deepseek-ai/dsh-session/types'
import { shortenTitle } from './project-graph.ts'
import type { QuoteAnchor, QuoteLink } from './quote-links.ts'
import { SideQuotes, type QuoteState, type QuotedSubmission, type QuoteHistory } from './quote-lifecycle.ts'

declare module '@deepseek-ai/dsh-api-session-controller/client' {
  interface SessionReferenceSourceMap {
    /** A side-by-side conversation pane in the Conversation deck. */
    sidePane: unknown
  }
}

/** One open side conversation pane. */
export interface SidePaneState {
  readonly id: string
  readonly sessionId: SessionId
  /** The conversation this pane was derived from, when it was started as a side chat. */
  readonly parentSessionId: SessionId | undefined
}

/** Maximum simultaneously visible conversation columns. */
export type PaneColumns = 2 | 3 | 4

/** Observable deck state. */
export interface PaneDeckState extends QuoteState {
  columns: PaneColumns
  panes: readonly SidePaneState[]
  /** Number of side conversations still being prepared. */
  opening: number
  /** Last creation failure, cleared by the next gesture. */
  error: string | undefined
  jump: { readonly link: QuoteLink; readonly serial: number } | undefined
}

/** Action face shared with the deck chrome and the per-Session header buttons. */
export interface PaneDeckFace {
  /** Observable deck snapshot. */
  readonly state: ObservableSnapshot<PaneDeckState>
  /** Fork a new side conversation from this conversation and insert it to its right. */
  openSide(sessionId: SessionId, anchor?: QuoteAnchor): void
  /** Remove an unsent side-chat excerpt from the composer. */
  clearPending(sessionId: SessionId): void
  /** Open the original conversation and load the selected passage. */
  openSource(link: QuoteLink): void
  /** Show an already existing conversation as a side pane at the far right. */
  openSession(sessionId: SessionId, fromId?: SessionId): void
  /** Set visible column capacity; shrinking keeps the newest end of the path. */
  setColumns(columns: PaneColumns): void
  /** Close one pane by pane identity. */
  close(paneId: string): void
  /** Close the pane displaying this conversation, when there is one. */
  closeSession(sessionId: SessionId): void
  /** Close every side pane. */
  closeAll(): void
  /** Whether this conversation currently occupies a side pane. */
  isSide(sessionId: SessionId): boolean
  /** Close side panes that duplicate the current main conversation. */
  reconcileMain(mainSessionId: SessionId | undefined): void
  /** The retained reference behind one pane, for its SessionProvider. */
  reference(paneId: string): SessionReference | undefined
  /** Clear the last failure message. */
  dismissError(): void
}

const EMPTY: PaneDeckState = {
  columns: 2, panes: [], opening: 0, error: undefined, quotes: [], pendingQuotes: [], unlinkedChildren: [], jump: undefined,
}

/**
 * Own the deck's side panes and their retained Session references.
 * References live here (not in React state) so a remount never drops a
 * conversation's retention.
 */
export class PaneDeck {
  /** Current columns, retained panes, excerpt edges and pending navigation. */
  readonly store: SnapshotStore<PaneDeckState>
  private readonly sideQuotes: SideQuotes
  private readonly references = new Map<string, SessionReference>()
  private readonly face: PaneDeckFace
  private sequence = 0
  private navigation = 0
  private disposed = false
  private isDisposed(): boolean { return this.disposed }
  private main: SessionId | undefined

  /**
   * @param sessions - Client Session Controller.
   * @param promote - Make a conversation the app's main view (left pane).
   */
  constructor(
    private readonly sessions: Pick<ISessions, 'list' | 'binding' | 'fork' | 'retain'>,
    private readonly promote: (sessionId: SessionId) => void = () => {},
    getStorage: () => Storage = () => localStorage,
    private readonly quoteError: (kind: 'storage' | 'draft' | 'source' | 'title') => string = kind => kind,
  ) {
    this.store = createSnapshotStore<PaneDeckState>(EMPTY)
    this.sideQuotes = new SideQuotes(sessions, getStorage, (state) => { this.patch(state) },
      () => { this.patch({ error: this.quoteError('storage') }) })
    this.face = {
      state: this.store,
      openSide: (sessionId, anchor) => { void this.openSide(sessionId, anchor) },
      clearPending: (sessionId) =>{  this.sideQuotes.clear(sessionId) },
      openSource: (link) => { void this.openSource(link) },
      openSession: (sessionId, fromId) => { this.openSession(sessionId, fromId) },
      setColumns: (columns) => { this.setColumns(columns) },
      close: (paneId) => { this.close(paneId) },
      closeSession: (sessionId) => { this.closeSession(sessionId) },
      closeAll: () => { this.closeAll() },
      isSide: sessionId => this.isSide(sessionId),
      reconcileMain: (mainSessionId) => { this.reconcileMain(mainSessionId) },
      reference: paneId => this.references.get(paneId),
      dismissError: () => { this.patch({ error: undefined }) },
    }
  }

  /**
   * Expose the deck to its slot entries.
   * @returns Stable actions and observable state.
   */
  faceOf(): PaneDeckFace {
    return this.face
  }

  /**
   * Fork a conversation into the next column.
   * @param parentSessionId - source conversation shown in the deck.
   * @param anchor - selected message excerpt to preserve as the child draft.
   */
  async openSide(parentSessionId: SessionId, anchor?: QuoteAnchor): Promise<void> {
    if (this.isDisposed() || this.store.getSnapshot().opening > 0) return
    this.patch({ opening: 1, error: undefined })
    try {
      const startedMain = this.main
      let published: SessionId | undefined
      const childId = await this.sessions.fork({
        sessionId: parentSessionId, origin: 'side', increaseTitle: anchor === undefined,
        ...(anchor === undefined ? {} : { atSeq: anchor.seq }),
        onCreated: (id) => { published = id },
      }).catch((error: unknown) => {
        if (published === undefined) throw error
        if (!this.isDisposed()) this.patch({ error: errorText(error) })
        return published
      })
      if (this.isDisposed()) return
      const visible = this.main === startedMain && (parentSessionId === this.main || this.isSide(parentSessionId))
      if (anchor !== undefined) this.sideQuotes.stage({ ...anchor, parent: parentSessionId, child: childId })
      if (visible) this.adopt(childId, parentSessionId, parentSessionId)
      if (anchor === undefined) return
      const reference = this.sessions.retain(childId, { source: 'sidePane', facets: { conversation: true } })
      try {
        await reference.ready
        if (this.isDisposed()) return
        const title = shortenTitle(anchor.text.trim().replace(/\s+/gu, ' '), 64)
        const renamed = await reference.binding.session.rename(title)
        if (!this.isDisposed() && !renamed.ok) this.patch({ error: this.quoteError('title') })
      } finally {
        reference.release()
      }
    } catch (error) {
      if (!this.isDisposed()) this.patch({ error: errorText(error) })
    } finally {
      if (!this.isDisposed()) this.patch({ opening: 0 })
    }
  }

  /**
   * Bind the passive history reader while the session RPC service is available.
   * @param history - current reader, or undefined when its provider unloads.
   */
  setQuoteHistory(history: QuoteHistory | undefined): void { this.sideQuotes.setHistory(history) }

  /**
   * Resolve one composer prompt against its unsent excerpt at dispatch time.
   * @param sessionId - receiving conversation.
   * @param text - serialized question after ordinary input arbitration.
   * @returns the quoted prompt with acceptance and failure callbacks, when applicable.
   */
  prepareQuote(sessionId: SessionId, text: string): QuotedSubmission | undefined {
    return this.sideQuotes.prepare(sessionId, text)
  }

  private async openSource(link: QuoteLink): Promise<void> {
    if (this.isDisposed()) return
    const navigation = ++this.navigation
    this.patch({ error: undefined })
    try {
      const parent = await this.visibleSource(link)
      if (this.isDisposed() || navigation !== this.navigation) return
      const row = this.sessions.list.getSnapshot().byId[parent]
      if (row === undefined) throw new Error(this.quoteError('source'))
      if ((row.retainedBy.mainView ?? 0) === 0 && !this.isSide(parent)) {
        this.promote(parent)
        this.main = parent
        this.adopt(link.child, parent, parent)
      }
      this.patch({ jump: { link: { ...link, parent }, serial: ++this.sequence } })
      const pane = this.store.getSnapshot().panes.find(candidate => candidate.sessionId === parent)
      if (pane !== undefined) await this.references.get(pane.id)?.ready
      await this.sessions.binding(parent)?.session.loadThrough(SessionSeq(link.seq))
    } catch (error) {
      if (!this.isDisposed() && navigation === this.navigation) this.patch({ error: errorText(error) })
    }
  }

  /** Older side chats exposed their inherited text. Find the ancestor that now renders the selection. */
  private async visibleSource(link: QuoteLink): Promise<SessionId> {
    let source = link.parent
    const visited = new Set<SessionId>()
    while (!this.isDisposed() && !visited.has(source)) {
      visited.add(source)
      const row = this.sessions.list.getSnapshot().byId[source]
      if (row?.origin !== 'side' || !row.parentId) break
      if (!await this.sideQuotes.inherited(source, link.seq)) break
      source = row.parentId
    }
    return source
  }

  /**
   * Open an existing conversation in a side pane.
   * @param sessionId - conversation to retain.
   * @param fromId - optional originating column after which to insert it.
   */
  openSession(sessionId: SessionId, fromId?: SessionId): void {
    if (this.isDisposed() || this.main === sessionId || this.isSide(sessionId)) return
    this.patch({ error: undefined })
    try {
      this.adopt(sessionId, this.parentOf(sessionId), fromId)
    } catch (error) {
      this.patch({ error: errorText(error) })
    }
  }

  /**
   * Release one side pane.
   * @param paneId - visible pane identity.
   */
  close(paneId: string): void {
    const pane = this.store.getSnapshot().panes.find(candidate => candidate.id === paneId)
    if (pane === undefined) return
    this.sideQuotes.clear(pane.sessionId)
    this.replacePanes(this.store.getSnapshot().panes.filter(candidate => candidate.id !== paneId))
  }

  /**
   * Release the visible pane for a Session.
   * @param sessionId - conversation to close.
   */
  closeSession(sessionId: SessionId): void {
    const pane = this.store.getSnapshot().panes.find(candidate => candidate.sessionId === sessionId)
    if (pane !== undefined) this.close(pane.id)
  }

  /** Close every side pane. */
  closeAll(): void {
    for (const pane of this.store.getSnapshot().panes) this.sideQuotes.clear(pane.sessionId)
    this.replacePanes([])
  }

  /**
   * Keep the rightmost conversations visible.
   * @param columns - maximum simultaneous panes.
   */
  setColumns(columns: PaneColumns): void {
    this.fit(this.store.getSnapshot().panes, columns)
  }

  /**
   * Check the currently retained columns.
   * @param sessionId - conversation to locate.
   * @returns Whether a visible side pane retains this conversation.
   */
  isSide(sessionId: SessionId): boolean {
    return this.store.getSnapshot().panes.some(pane => pane.sessionId === sessionId)
  }

  /**
   * Keep the deck consistent with the current main conversation: a session
   * shown on the left is not also shown as a side pane.
   * @param mainSessionId - the currently selected main conversation.
   */
  reconcileMain(mainSessionId: SessionId | undefined): void {
    if (mainSessionId === this.main) return
    this.main = mainSessionId
    const panes = this.store.getSnapshot().panes
    if (panes.length === 0) return
    const index = panes.findIndex(pane => pane.sessionId === mainSessionId)
    this.replacePanes(index < 0 ? [] : panes.slice(index + 1))
  }

  /** Release every retained reference. */
  dispose(): void {
    this.disposed = true
    this.sideQuotes.dispose()
    for (const reference of this.references.values()) reference.release()
    this.references.clear()
    this.store.set(EMPTY)
  }

  private adopt(sessionId: SessionId, parentSessionId: SessionId | undefined, fromId?: SessionId): SessionReference {
    const id = `pane-${++this.sequence}`
    const reference = this.sessions.retain(sessionId, { source: 'sidePane', facets: { conversation: true } })
    void reference.ready.catch(() => { /* The conversation renders its own open failure. */ })
    this.references.set(id, reference)
    const { panes, columns } = this.store.getSnapshot()
    const end = fromId === undefined ? panes.length
      : fromId === this.main ? 0 : panes.findIndex(pane => pane.sessionId === fromId) + 1
    try {
      this.fit([...panes.slice(0, end), { id, sessionId, parentSessionId }], columns)
    } catch (error) {
      this.references.delete(id)
      reference.release()
      throw error
    }
    return reference
  }

  private fit(panes: readonly SidePaneState[], columns: PaneColumns): void {
    const promoted = panes[panes.length - columns]
    if (promoted !== undefined) {
      this.promote(promoted.sessionId)
      this.main = promoted.sessionId
    }
    this.replacePanes(panes.slice(-(columns - 1)), columns)
  }

  private replacePanes(panes: readonly SidePaneState[], columns = this.store.getSnapshot().columns): void {
    const keep = new Set(panes.map(pane => pane.id))
    for (const [id, reference] of this.references) {
      if (keep.has(id)) continue
      this.references.delete(id)
      reference.release()
    }
    this.patch({ panes, columns })
  }

  private parentOf(sessionId: SessionId): SessionId | undefined {
    return this.sessions.list.getSnapshot().byId[sessionId]?.parentId
  }

  private patch(next: Partial<PaneDeckState>): void {
    this.store.update((draft) => {
      if (next.columns !== undefined) draft.columns = next.columns
      if (next.panes !== undefined) draft.panes = next.panes
      if (next.opening !== undefined) draft.opening = next.opening
      if ('error' in next) draft.error = next.error
      if (next.quotes !== undefined) draft.quotes = [...next.quotes]
      if (next.pendingQuotes !== undefined) draft.pendingQuotes = [...next.pendingQuotes]
      if (next.unlinkedChildren !== undefined) draft.unlinkedChildren = [...next.unlinkedChildren]
      if ('jump' in next) draft.jump = next.jump
    })
  }
}

/** Human-readable failure text from an unknown throw. */
function errorText(error: unknown): string {
  if (error instanceof Error && error.message !== '') return error.message
  return String(error)
}
