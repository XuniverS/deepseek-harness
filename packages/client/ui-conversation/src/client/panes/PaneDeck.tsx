/**
 * Conversation pane deck: the leftmost main conversation and its side chats.
 *
 * Starting a side chat forks the conversation it was started from, so the new
 * pane inherits that context; the previous conversation keeps the left main
 * position and the new one opens to its right. The window bar above the deck
 * always names the leftmost pane and shows its session path.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import type { InjectFace, PropsLocale, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { workspaceTitleOf } from '@deepseek-ai/dsh-util-workspace-path'
import type { PaneDeckFace } from './deck.ts'
import { sessionStorePath } from './pane-paths.ts'
import { buildProjectGraph } from './project-graph.ts'
import { PaneTopBar } from './PaneTopBar.tsx'
import { ProjectGraphOverlay } from './ProjectGraphOverlay.tsx'
import css from './PaneDeck.module.css'

/** Business callbacks injected into the deck. */
export interface PaneDeckInjected {
  /** Side-pane face shared with the deck chrome and header actions. */
  readonly panes: PaneDeckFace
}

/** Full props composed from the slot contract. */
export type PaneDeckProps =
  & PropsRuntime<'main'>
  & PropsRenderSlots<'main.conversation'>
  & InjectFace<PaneDeckInjected>
  & PropsLocale<'conversation.panes'>

/** The main conversation selected by the workspace navigation. */
function mainSessionId(state: SessionListState): SessionId | undefined {
  for (const row of Object.values(state.byId)) {
    if ((row.retainedBy.mainView ?? 0) > 0) return row.id
  }
  return undefined
}

/**
 * Render the deck: window bar, pane row, and the project graph sheet.
 * @param props - frame runtime, the indexed Conversation renderer, deck face, and copy.
 * @returns the deck subtree.
 */
export function PaneDeck({ panes, renderSlot, SessionProvider, useSessions, t }: PaneDeckProps): ReactNode {
  const deck = useSyncExternalStore(panes.state.subscribe, panes.state.getSnapshot, panes.state.getSnapshot)
  const list = useSessions(state => state)
  const primaryId = mainSessionId(list)
  const primaryRow = primaryId === undefined ? undefined : list.byId[primaryId]
  const primaryPath = primaryId === undefined ? undefined : sessionStorePath(primaryRow?.cwd, primaryId)
  const project = primaryRow?.cwd === undefined ? '' : workspaceTitleOf(primaryRow.cwd)

  // A conversation shown on the left must not stay duplicated as a side pane.
  useEffect(() => {
    panes.reconcileMain(primaryId)
  }, [panes, primaryId])

  const graph = useMemo(() => buildProjectGraph(list, primaryRow?.cwd), [list, primaryRow?.cwd])
  const openSessionIds = deck.panes.map(pane => pane.sessionId)
  const [graphOpen, setGraphOpen] = useState(false)
  const rowRef = useRef<HTMLDivElement>(null)
  const sideRef = useRef<HTMLElement>(null)
  const [sideWidth, setSideWidth] = useState<number | null>(null)

  const startResize = (event: ReactPointerEvent<HTMLDivElement>): void => {
    event.preventDefault()
    const row = rowRef.current
    const side = sideRef.current
    if (row === null || side === null) return
    const startX = event.clientX
    const startWidth = side.getBoundingClientRect().width
    const maxWidth = Math.max(320, row.getBoundingClientRect().width - 380)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    const onMove = (moveEvent: globalThis.PointerEvent): void => {
      const next = Math.min(maxWidth, Math.max(320, startWidth - (moveEvent.clientX - startX)))
      setSideWidth(next)
    }
    const onEnd = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
  }

  return (
    <div className={css.deck}>
      <PaneTopBar
        t={t}
        primaryTitle={primaryRow?.displayTitle}
        primaryPath={primaryPath}
        paneCount={deck.panes.length + 1}
        opening={deck.opening > 0}
        error={deck.error}
        graphOpen={graphOpen}
        onNewSide={() => {
          if (primaryId !== undefined) panes.openSide(primaryId)
        }}
        onToggleGraph={() => { setGraphOpen(open => !open) }}
        onCloseAll={() => { panes.closeAll() }}
        onDismissError={() => { panes.dismissError() }}
      />
      <div ref={rowRef} className={css.row} data-pane-row>
        <section className={css.pane} data-pane-primary aria-label={t('bar.primary')}>
          {/* The main pane inherits the root session-maybe binding: with no
              session selected it must still render the Conversation hero. */}
          {renderSlot('main.conversation', {})}
        </section>
        {deck.panes.length > 0 && (
          <div className={css.splitter} role="separator" aria-orientation="vertical"
            aria-label={t('bar.resize')} onPointerDown={startResize} />
        )}
        {deck.panes.map((pane) => {
          const reference = panes.reference(pane.id)
          return (
            <section
              key={pane.id}
              ref={sideRef}
              className={css.pane}
              data-pane-side
              aria-label={t('bar.side')}
              style={sideWidth === null ? undefined : { width: sideWidth, flexBasis: sideWidth }}>
              {reference === undefined
                ? null
                : <SessionProvider session={reference}>{renderSlot('main.conversation', {})}</SessionProvider>}
            </section>
          )
        })}
      </div>
      {graphOpen && (
        <ProjectGraphOverlay
          t={t}
          graph={graph}
          project={project}
          primarySessionId={primaryId}
          openSessionIds={openSessionIds}
          onOpen={(sessionId) => { panes.openSession(sessionId) }}
          onClose={() => { setGraphOpen(false) }}
        />
      )}
    </div>
  )
}
