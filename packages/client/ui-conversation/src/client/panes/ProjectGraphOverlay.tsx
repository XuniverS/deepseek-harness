/** Obsidian-style project graph over the deck: conversations as nodes, context inheritance as lines. */
import { useEffect, useState, type ReactNode } from 'react'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import { Button, IconCloseOutlineRegular, IconBranchOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import {
  layoutProjectGraph, relationsOf, shortenTitle, type ProjectGraph, type ProjectGraphNode, type ProjectGraphNodeBox,
} from './project-graph.ts'
import type { QuoteLink } from './quote-links.ts'
import css from './ProjectGraphOverlay.module.css'

/** Inputs of the project graph overlay. */
export interface ProjectGraphOverlayProps {
  readonly graph: ProjectGraph
  /** Display name of the project directory. */
  readonly project: string
  /** Conversation shown by the main pane. */
  readonly primarySessionId: SessionId | undefined
  /** Conversations already open in side panes. */
  readonly openSessionIds: readonly SessionId[]
  readonly quotes: readonly QuoteLink[]
  readonly onSource: (link: QuoteLink) => void
  readonly onOpen: (sessionId: SessionId) => void
  readonly onClose: () => void
  readonly t: TranslateNS<'conversation.panes'>
}

/**
 * Render the project graph sheet.
 * @param props - graph, project label, open state, and gestures.
 * @returns the overlay.
 */
export function ProjectGraphOverlay(props: ProjectGraphOverlayProps): ReactNode {
  const [selected, setSelected] = useState<SessionId | undefined>(props.primarySessionId)
  const [selectedQuote, setSelectedQuote] = useState<QuoteLink>()
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') props.onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey) }
  }, [props.onClose])
  const layout = layoutProjectGraph(props.graph)
  const boxesById = new Map(layout.boxes.map(box => [box.node.id, box]))
  const relations = relationsOf(props.graph, selected)
  const selectedNode = props.graph.nodes.find(node => node.id === selected)
  const quotesByChild = new Map(props.quotes.map(link => [link.child, link]))
  const selectNode = (id: SessionId): void => { setSelected(id); setSelectedQuote(undefined) }
  const canOpen = (id: SessionId): boolean =>
    id !== props.primarySessionId && !props.openSessionIds.includes(id)

  const open = (id: SessionId): void => {
    if (!canOpen(id)) return
    props.onOpen(id)
  }

  return (
    <div className={css.overlay} data-project-graph>
      <section className={css.sheet} role="dialog" aria-modal="true" aria-label={props.t('graph.title')}>
        <header className={css.header}>
          <div className={css.heading}>
            <IconBranchOutlineRegular size={17} />
            <div className={css.headingText}>
              <strong>{props.t('graph.title')}</strong>
              <span>{props.t('graph.subtitle', { project: props.project, count: props.graph.nodes.length })}</span>
            </div>
          </div>
          <Button size="sm" variant="ghost" aria-label={props.t('graph.close')} onClick={props.onClose}
            className={css.close}>
            <IconCloseOutlineRegular size={16} />
          </Button>
        </header>
        {props.graph.nodes.length === 0
          ? <div className={css.empty}>{props.project === '' ? props.t('graph.noProject') : props.t('graph.empty')}</div>
          : (
            <div className={css.body}>
              <div className={css.canvasScroll}>
                <svg
                  className={css.canvas}
                  width={layout.width}
                  height={layout.height}
                  viewBox={`0 0 ${layout.width} ${layout.height}`}
                  role="group"
                  aria-label={props.t('graph.title')}
                >
                  <defs>
                    <marker id="pane-graph-forward" viewBox="0 0 10 10" refX="9" refY="5"
                      markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                      <path d="M 0 0 L 10 5 L 0 10 z" className={css.arrowForward} />
                    </marker>
                    <marker id="pane-graph-backward" viewBox="0 0 10 10" refX="9" refY="5"
                      markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                      <path d="M 0 0 L 10 5 L 0 10 z" className={css.arrowBackward} />
                    </marker>
                  </defs>
                  {props.graph.edges.map((edge) => {
                    const from = boxesById.get(edge.from)
                    const to = boxesById.get(edge.to)
                    if (from === undefined || to === undefined) return null
                    const x1 = from.x + from.width
                    const y1 = from.y + from.height / 2
                    const x2 = to.x
                    const y2 = to.y + to.height / 2
                    const mid = (x1 + x2) / 2
                    const quote = quotesByChild.get(edge.to)
                    const link = quote?.parent === edge.from ? quote : undefined
                    const chooseLink = (): void => { setSelected(edge.to); setSelectedQuote(link) }
                    return (
                      <path
                        key={`${edge.from}-${edge.to}`}
                        className={css.link}
                        data-quote={link === undefined ? undefined : ''}
                        tabIndex={link === undefined ? undefined : 0}
                        role={link === undefined ? undefined : 'button'}
                        aria-label={link?.text}
                        onClick={link === undefined ? undefined : chooseLink}
                        onKeyDown={link === undefined ? undefined : (event) => {
                          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); chooseLink() }
                        }}
                        d={`M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`}
                        markerStart="url(#pane-graph-backward)"
                        markerEnd="url(#pane-graph-forward)"
                      >{link === undefined ? null : <title>{link.text}</title>}</path>
                    )
                  })}
                  {layout.boxes.map(box => (
                    <GraphNode
                      key={box.node.id}
                      box={box}
                      primary={box.node.id === props.primarySessionId}
                      selected={box.node.id === selected}
                      onSelect={() => { selectNode(box.node.id) }}
                      onOpen={() => { open(box.node.id) }}
                    />
                  ))}
                </svg>
              </div>
              <aside className={css.details}>
                {selectedNode === undefined
                  ? (
                    <div className={css.legend}>
                      <span><i className={css.legendForward} />{props.t('graph.legend.forward')}</span>
                      <span><i className={css.legendBackward} />{props.t('graph.legend.backward')}</span>
                    </div>
                  )
                  : (
                    <>
                      <div className={css.selectedTitle}>{selectedNode.title}</div>
                      <div className={css.selectedMeta}>
                        {selectedNode.parentId === undefined
                          ? props.t('graph.derived')
                          : props.t('graph.depth', { depth: selectedNode.depth })}
                      </div>
                      {selectedQuote !== undefined && <button type="button" className={css.quoteDetail}
                        onClick={() => { props.onSource(selectedQuote) }}>
                        <span>{selectedQuote.text}</span>
                        <strong>{props.t('quote.source')}</strong>
                      </button>}
                      <RelationList
                        heading={props.t('graph.forward')}
                        hint={props.t('graph.forwardHint')}
                        nodes={relations.forward}
                        empty={props.t('graph.none')}
                        canOpen={canOpen}
                        openLabel={props.t('graph.open')}
                        onOpen={open}
                        onSelect={selectNode}
                      />
                      <RelationList
                        heading={props.t('graph.backward')}
                        hint={props.t('graph.backwardHint')}
                        nodes={relations.backward}
                        empty={props.t('graph.none')}
                        canOpen={canOpen}
                        openLabel={props.t('graph.open')}
                        onOpen={open}
                        onSelect={selectNode}
                      />
                      {canOpen(selectedNode.id) && (
                        <Button size="sm" variant="primary" className={css.openButton}
                          onClick={() => { open(selectedNode.id) }}>
                          {props.t('graph.open')}
                        </Button>
                      )}
                    </>
                  )}
              </aside>
            </div>
          )}
      </section>
    </div>
  )
}

/** One conversation node. */
function GraphNode({ box, primary, selected, onSelect, onOpen }: {
  box: ProjectGraphNodeBox
  primary: boolean
  selected: boolean
  onSelect: () => void
  onOpen: () => void
}): ReactNode {
  return (
    <g
      className={css.node}
      data-primary={primary || undefined}
      data-selected={selected || undefined}
      onClick={onSelect}
      onDoubleClick={onOpen}
      transform={`translate(${box.x} ${box.y})`}
    >
      <rect className={css.nodeRect} width={box.width} height={box.height} rx={10} ry={10} />
      <text className={css.nodeTitle} x={12} y={21}>{shortenTitle(box.node.title, 15)}</text>
      <text className={css.nodeMeta} x={12} y={39}>{primary ? '◆ ' : ''}{box.node.id.slice(0, 18)}</text>
    </g>
  )
}

/** Forward or backward relation list of the selected conversation. */
function RelationList({ heading, hint, nodes, empty, canOpen, openLabel, onOpen, onSelect }: {
  heading: string
  hint: string
  nodes: readonly ProjectGraphNode[]
  empty: string
  canOpen: (id: SessionId) => boolean
  openLabel: string
  onOpen: (id: SessionId) => void
  onSelect: (id: SessionId) => void
}): ReactNode {
  return (
    <div className={css.relation}>
      <div className={css.relationHeading}>{heading}</div>
      <div className={css.relationHint}>{hint}</div>
      {nodes.length === 0
        ? <div className={css.relationEmpty}>{empty}</div>
        : nodes.map(node => (
          <div key={node.id} className={css.relationRow}>
            <button type="button" className={css.relationTitle} onClick={() => { onSelect(node.id) }}>
              {node.title}
            </button>
            {canOpen(node.id) && (
              <Tooltip label={openLabel} side="left" delayMs={400}>
                <Button size="sm" variant="ghost" className={css.openOne} onClick={() => { onOpen(node.id) }}>
                  ↦
                </Button>
              </Tooltip>
            )}
          </div>
        ))}
    </div>
  )
}
