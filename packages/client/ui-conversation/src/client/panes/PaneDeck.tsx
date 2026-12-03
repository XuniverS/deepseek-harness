/** Ordered conversation columns, their title path, and the current project graph. */
import { Fragment, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import type { InjectFace, PropsLocale, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { SessionListState, SessionReference } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { workspaceTitleOf } from '@deepseek-ai/dsh-util-workspace-path'
import type { PaneDeckFace, PaneDeckState } from './deck.ts'
import { buildProjectGraph, conversationPath } from './project-graph.ts'
import { PaneTopBar } from './PaneTopBar.tsx'
import { ProjectGraphOverlay } from './ProjectGraphOverlay.tsx'
import { PaneQuotes } from './PaneQuotes.tsx'
import type { QuoteLink } from './quote-links.ts'
import css from './PaneDeck.module.css'

/** Business callbacks injected into the deck. */
export interface PaneDeckInjected {
  readonly panes: PaneDeckFace
  readonly hooks: { paneDeck: ObservableSnapshot<PaneDeckState> }
}

/** Full props composed from the slot contract. */
export type PaneDeckProps =
  & PropsRuntime<'main'>
  & PropsRenderSlots<'main.conversation'>
  & InjectFace<PaneDeckInjected>
  & PropsLocale<'conversation.panes'>

function ConversationColumn({ sessionId, reference, primary, panes, renderSlot, SessionProvider, quotes, titles, jump, t, width }:
  Pick<PaneDeckProps, 'panes' | 'renderSlot' | 't' | 'SessionProvider'> & {
    sessionId: SessionId | undefined
    reference: SessionReference | undefined
    primary: boolean
    quotes: readonly QuoteLink[]
    titles: ReadonlyMap<SessionId, string>
    jump: PaneDeckState['jump']
    width?: number | undefined
  }): ReactNode {
  const root = useRef<HTMLElement>(null)
  const conversation = renderSlot('main.conversation', {})
  return <section ref={root} className={css.pane} data-pane-session={sessionId}
    data-pane-primary={primary || undefined} data-pane-side={!primary || undefined}
    aria-label={t(primary ? 'bar.primary' : 'bar.side')}
    style={width === undefined ? undefined : { flex: `0 0 ${width}px` }}>
    <SessionProvider {...(primary ? {} : { session: reference })} empty={() => conversation}>{conversation}</SessionProvider>
    <PaneQuotes pane={root} sessionId={sessionId} panes={panes} quotes={quotes} titles={titles} jump={jump} t={t} />
  </section>
}

function mainSessionId(state: SessionListState): SessionId | undefined {
  return Object.values(state.byId).find(row => (row.retainedBy.mainView ?? 0) > 0)?.id
}

/**
 * Render the conversation deck, keeping each column mounted when its position changes.
 * @param props - frame runtime, conversation renderer, deck state, and translated copy.
 * @returns the deck subtree.
 */
export function PaneDeck({ panes, renderSlot, SessionProvider, useSessions, useWorkspaces, usePaneDeck, t }: PaneDeckProps): ReactNode {
  const deck = usePaneDeck(state => state)
  const list = useSessions(state => state)
  const primaryId = mainSessionId(list)
  // The empty hero adopts the first Session's DOM, including a focused draft.
  const adopted = useRef<SessionId | undefined>(undefined)
  if (primaryId === undefined || adopted.current === undefined) adopted.current = primaryId
  const primaryRow = primaryId === undefined ? undefined : list.byId[primaryId]
  const cwd = primaryRow?.cwd
  const project = cwd === undefined ? '' : workspaceTitleOf(cwd)
  const archived = useWorkspaces(state => state.archivedSessionIds)
  const sides = deck.panes.filter(pane => pane.sessionId !== primaryId)
  const activeId = sides.at(-1)?.sessionId ?? primaryId
  useLayoutEffect(() => { panes.reconcileMain(primaryId) }, [panes, primaryId])
  const [graphOpen, setGraphOpen] = useState(false)
  const lineage = useMemo(() => buildProjectGraph(list, cwd, deck.quotes, [], { activeDraftId: activeId }),
    [list, cwd, deck.quotes, activeId])
  const graph = useMemo(() => graphOpen
    ? buildProjectGraph(list, cwd, deck.quotes, deck.unlinkedChildren, { archivedSessionIds: archived }) : lineage,
  [graphOpen, list, cwd, deck.quotes, deck.unlinkedChildren, archived, lineage])
  const titles = useMemo(() => new Map(Object.values(list.byId).filter(row => row.cwd === cwd)
    .map(row => [row.id, row.displayTitle])), [list, cwd])
  const projectQuotes = useMemo(() => deck.quotes.filter(link => titles.has(link.parent) && titles.has(link.child)),
    [titles, deck.quotes])
  const path = activeId === undefined ? undefined : conversationPath(lineage, activeId) ?? `/${titles.get(activeId) ?? t('bar.noSession')}`
  const rowRef = useRef<HTMLDivElement>(null)
  const [sideWidth, setSideWidth] = useState<number>()
  const drag = useRef<{ x: number; width: number; max: number } | undefined>(undefined)
  const twoPanes = sides.length === 1

  const startResize = (event: PointerEvent<HTMLDivElement>): void => {
    const row = rowRef.current
    const side = event.currentTarget.nextElementSibling
    if (row === null || side === null) return
    event.preventDefault()
    drag.current = { x: event.clientX, width: side.getBoundingClientRect().width, max: Math.max(280, row.clientWidth - 280) }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  return <div className={css.deck}>
    <PaneTopBar t={t} primaryTitle={primaryRow?.displayTitle} primaryPath={path}
      paneCount={sides.length + 1} columns={deck.columns} onColumns={(value) => { panes.setColumns(value) }}
      opening={deck.opening > 0} error={deck.error} graphOpen={graphOpen}
      onNewSide={() => { if (activeId !== undefined) panes.openSide(activeId) }}
      onToggleGraph={() => { setGraphOpen(open => !open) }}
      onCloseAll={() => { panes.closeAll() }} onDismissError={() => { panes.dismissError() }} />
    <div ref={rowRef} className={css.row} data-pane-row>
      {[{ sessionId: primaryId, id: undefined }, ...sides].map(({ sessionId, id }, index) =>
        <Fragment key={sessionId === adopted.current ? 'hero' : `session:${sessionId}`}>
          {twoPanes && index === 1 && <div className={css.splitter} role="separator" aria-orientation="vertical"
            aria-label={t('bar.resize')} onPointerDown={startResize} onPointerMove={(event) => {
              if (drag.current) setSideWidth(Math.min(drag.current.max, Math.max(280, drag.current.width + drag.current.x - event.clientX)))
            }} onLostPointerCapture={() => { drag.current = undefined }} />}
          <ConversationColumn primary={index === 0} reference={id === undefined ? undefined : panes.reference(id)}
            sessionId={sessionId} width={twoPanes && index === 1 ? sideWidth : undefined} panes={panes}
            renderSlot={renderSlot} SessionProvider={SessionProvider} t={t} jump={deck.jump} titles={titles}
            quotes={cwd ? projectQuotes : projectQuotes.filter(link => link.parent === sessionId || link.child === sessionId)} />
        </Fragment>)}
    </div>
    {graphOpen && <ProjectGraphOverlay t={t} graph={graph} project={project} primarySessionId={primaryId}
      openSessionIds={sides.map(pane => pane.sessionId)} quotes={projectQuotes}
      onSource={(link) => { panes.openSource(link); setGraphOpen(false) }}
      onOpen={(id) => { panes.openSession(id); setGraphOpen(false) }} onClose={() => { setGraphOpen(false) }} />}
  </div>
}
