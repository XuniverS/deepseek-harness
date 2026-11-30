/**
 * Side-pane deck state: the conversations displayed beside the leftmost main
 * conversation. A side pane is a forked child of the conversation it was
 * started from — it inherits that conversation's context, so the two are
 * linked forward (derive) and backward (origin) in the project graph.
 */
import { createSnapshotStore, type ObservableSnapshot, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ISessions, SessionReference } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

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

/** Observable deck state. */
export interface PaneDeckState {
  panes: readonly SidePaneState[]
  /** Number of side conversations still being prepared. */
  opening: number
  /** Last creation failure, cleared by the next gesture. */
  error: string | undefined
}

/** Action face shared with the deck chrome and the per-Session header buttons. */
export interface PaneDeckFace {
  /** Observable deck snapshot. */
  readonly state: ObservableSnapshot<PaneDeckState>
  /** Fork a new side conversation from this conversation and insert it to its right. */
  openSide(sessionId: SessionId): void
  /** Show an already existing conversation as a side pane at the far right. */
  openSession(sessionId: SessionId): void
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

const EMPTY: PaneDeckState = { panes: [], opening: 0, error: undefined }

/**
 * Own the deck's side panes and their retained Session references.
 * References live here (not in React state) so a remount never drops a
 * conversation's retention.
 */
export class PaneDeck {
  readonly store: SnapshotStore<PaneDeckState>
  private readonly references = new Map<string, SessionReference>()
  private readonly face: PaneDeckFace
  private sequence = 0
  private disposed = false

  /**
   * @param sessions - Client Session Controller.
   * @param promote - Make a conversation the app's main view (left pane).
   */
  constructor(
    private readonly sessions: ISessions,
    private readonly promote: (sessionId: SessionId) => void = () => {},
  ) {
    this.store = createSnapshotStore<PaneDeckState>(EMPTY)
    this.face = {
      state: this.store,
      openSide: (sessionId) => { void this.openSide(sessionId) },
      openSession: (sessionId) => { this.openSession(sessionId) },
      close: (paneId) => { this.close(paneId) },
      closeSession: (sessionId) => { this.closeSession(sessionId) },
      closeAll: () => { this.closeAll() },
      isSide: sessionId => this.isSide(sessionId),
      reconcileMain: (mainSessionId) => { this.reconcileMain(mainSessionId) },
      reference: paneId => this.references.get(paneId),
      dismissError: () => { this.patch({ error: undefined }) },
    }
  }

  /** Stable face handed to slot entries. */
  faceOf(): PaneDeckFace {
    return this.face
  }

  /** Fork a side conversation from a conversation and place it to the right. */
  async openSide(parentSessionId: SessionId): Promise<void> {
    if (this.disposed) return
    this.patch({ opening: this.store.getSnapshot().opening + 1, error: undefined })
    try {
      // A side pane that starts its own side chat takes the left main seat:
      // the deck never shows more than the two-pane main + side pair.
      if (this.isSide(parentSessionId)) this.promote(parentSessionId)
      const childId = await this.forkOrCreate(parentSessionId)
      if (this.disposed) return
      this.adopt(childId, parentSessionId)
    } catch (error) {
      if (!this.disposed) this.patch({ error: errorText(error) })
    } finally {
      if (!this.disposed) this.patch({ opening: this.store.getSnapshot().opening - 1 })
    }
  }

  /** Show an existing conversation as a side pane. */
  openSession(sessionId: SessionId): void {
    if (this.disposed || this.isSide(sessionId)) return
    this.patch({ error: undefined })
    try {
      this.adopt(sessionId, this.parentOf(sessionId))
    } catch (error) {
      this.patch({ error: errorText(error) })
    }
  }

  /** Close one pane and release the Session reference that kept it open. */
  close(paneId: string): void {
    const pane = this.store.getSnapshot().panes.find(candidate => candidate.id === paneId)
    if (pane === undefined) return
    this.references.get(paneId)?.release()
    this.references.delete(paneId)
    this.patch({ panes: this.store.getSnapshot().panes.filter(candidate => candidate.id !== paneId) })
  }

  /** Close the pane that displays one conversation. */
  closeSession(sessionId: SessionId): void {
    const pane = this.store.getSnapshot().panes.find(candidate => candidate.sessionId === sessionId)
    if (pane !== undefined) this.close(pane.id)
  }

  /** Close every side pane. */
  closeAll(): void {
    for (const pane of this.store.getSnapshot().panes) {
      this.references.get(pane.id)?.release()
      this.references.delete(pane.id)
    }
    this.patch({ panes: [] })
  }

  /** Whether one conversation occupies a side pane. */
  isSide(sessionId: SessionId): boolean {
    return this.store.getSnapshot().panes.some(pane => pane.sessionId === sessionId)
  }

  /**
   * Keep the deck consistent with the current main conversation: a session
   * shown on the left is not also shown as a side pane.
   * @param mainSessionId - the currently selected main conversation.
   */
  reconcileMain(mainSessionId: SessionId | undefined): void {
    if (mainSessionId === undefined) return
    for (const pane of this.store.getSnapshot().panes) {
      if (pane.sessionId === mainSessionId) this.close(pane.id)
    }
  }

  /** Release every retained reference. */
  dispose(): void {
    this.disposed = true
    for (const reference of this.references.values()) reference.release()
    this.references.clear()
    this.store.set(EMPTY)
  }

  private async forkOrCreate(parentSessionId: SessionId): Promise<SessionId> {
    try {
      return await this.sessions.fork({ sessionId: parentSessionId, increaseTitle: true, origin: 'side' })
    } catch (error) {
      // A conversation the Host cannot fork still deserves a side pane; an
      // empty child in the same directory connects by lineage but not context.
      const cwd = this.sessions.list.getSnapshot().byId[parentSessionId]?.cwd
      console.warn('[ui-conversation] side pane fork failed, creating a blank child:', error)
      return cwd === undefined ? await this.sessions.create() : await this.sessions.create({ cwd })
    }
  }

  private adopt(sessionId: SessionId, parentSessionId: SessionId | undefined): void {
    // One side pane at a time: a new side chat takes the previous one's seat.
    this.closeAll()
    const id = `pane-${++this.sequence}`
    const reference = this.sessions.retain(sessionId, {
      source: 'sidePane',
      facets: { conversation: true },
    })
    this.references.set(id, reference)
    this.patch({ panes: [{ id, sessionId, parentSessionId }] })
    void reference.ready.catch(() => {
      // The pane stays; its conversation renders its own open failure.
    })
  }

  private parentOf(sessionId: SessionId): SessionId | undefined {
    return this.sessions.list.getSnapshot().byId[sessionId]?.parentId
  }

  private patch(next: Partial<PaneDeckState>): void {
    this.store.update((draft) => {
      if (next.panes !== undefined) draft.panes = next.panes
      if (next.opening !== undefined) draft.opening = next.opening
      if ('error' in next) draft.error = next.error
    })
  }
}

/** Human-readable failure text from an unknown throw. */
function errorText(error: unknown): string {
  if (error instanceof Error && error.message !== '') return error.message
  return String(error)
}
