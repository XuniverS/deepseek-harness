/**
 * Project-conversation graph: the sessions of one working directory linked by
 * durable fork lineage. A child inherits its parent's context, so the line
 * between them is the context connection — forward from the source, backward
 * from the derived conversation.
 */
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { QuoteLink } from './quote-links.ts'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/**
 * Shorten a title while preserving complete displayed characters.
 * @param title - full conversation or quote title.
 * @param limit - maximum graphemes including the ellipsis.
 * @returns the title or its shortened display.
 */
export function shortenTitle(title: string, limit: number): string {
  const result: string[] = []
  for (const { segment } of segmenter.segment(title)) {
    if (result.length === limit) return result.slice(0, -1).join('') + '…'
    result.push(segment)
  }
  return title
}

/** One conversation node of a project graph. */
export interface ProjectGraphNode {
  readonly id: SessionId
  readonly title: string
  readonly parentId: SessionId | undefined
  /** Distance from a root conversation; 0 for a conversation without a parent in this project. */
  readonly depth: number
  readonly updatedAt: number
}

/** A context link, directed from the source conversation to its derived conversation. */
export interface ProjectGraphEdge {
  readonly from: SessionId
  readonly to: SessionId
}

/** Project conversations and their inheritance links. */
export interface ProjectGraph {
  readonly nodes: readonly ProjectGraphNode[]
  readonly edges: readonly ProjectGraphEdge[]
}

/** Conversation relations around one node. */
export interface ProjectRelations {
  /** Derived conversations: they inherit this conversation's context (正向关联). */
  readonly forward: readonly ProjectGraphNode[]
  /** Source conversations this one was derived from (反向关联). */
  readonly backward: readonly ProjectGraphNode[]
}

interface ProjectGraphOptions {
  readonly activeDraftId?: SessionId | undefined
  readonly archivedSessionIds?: readonly SessionId[]
}

/**
 * Build a project forest from excerpt links and recorded Session lineage.
 * @param list - Session catalog with live titles.
 * @param cwd - active project directory.
 * @param quotes - locally recorded excerpt links.
 * @param unlinkedChildren - excerpt forks whose selection has not been used in a question.
 * @param options - optional breadcrumb session and archives omitted unless needed for visible ancestry.
 * @returns the project in breadth-first order, with matching forward and backward edges.
 */
export function buildProjectGraph(list: SessionListState, cwd: string | undefined, quotes: readonly QuoteLink[] = [],
  unlinkedChildren: readonly SessionId[] = [], options: ProjectGraphOptions = {}): ProjectGraph {
  if (!cwd) return { nodes: [], edges: [] }
  const unlinked = new Set(unlinkedChildren)
  const links = new Map(quotes.map(link => [link.child, link]))
  const rows = list.ids.flatMap((id) => {
    const row = list.byId[id]
    return row?.cwd === cwd && row.origin !== 'subagent' ? [row] : []
  })
  const byId = new Map(rows.map(row => [row.id, row]))
  const parents = new Map<SessionId, SessionId>()
  for (const row of rows) {
    if (unlinked.has(row.id)) continue
    const quoted = links.get(row.id)?.parent
    const parent = quoted !== undefined && byId.has(quoted) ? quoted : row.parentId
    if (parent !== undefined && parent !== row.id && byId.has(parent)) parents.set(row.id, parent)
  }
  // Older or imported lineage can contain a cycle. Drop one deterministic edge per cycle.
  const ids = [...byId.keys()].sort()
  const visited = new Set<SessionId>()
  for (const id of ids) {
    let cursor: SessionId | undefined = id
    const path = new Set<SessionId>()
    while (cursor !== undefined && !visited.has(cursor)) {
      if (path.has(cursor)) {
        parents.delete(cursor)
        break
      }
      path.add(cursor)
      cursor = parents.get(cursor)
    }
    for (const member of path) visited.add(member)
  }

  const archived = new Set(options.archivedSessionIds)
  const visible = new Set<SessionId>()
  for (const row of rows) {
    const lastPromptAt = row.projectionValues?.sessionListMetadata?.lastPromptAt
    // The Host starts summary activity at creation. A strictly earlier prompt belongs to the inherited prefix.
    const engaged = row.origin === 'side' && lastPromptAt !== undefined
      ? row.running || (lastPromptAt !== null && lastPromptAt >= row.updatedAt)
      : !row.blank
    if (row.id !== options.activeDraftId && (archived.has(row.id) || (!engaged && !links.has(row.id)))) continue
    let cursor: SessionId | undefined = row.id
    while (cursor !== undefined && !visible.has(cursor)) {
      visible.add(cursor)
      cursor = parents.get(cursor)
    }
  }

  const children = new Map<SessionId, SessionId[]>()
  const queue: { id: SessionId; depth: number }[] = []
  const nodes: ProjectGraphNode[] = []
  const edges: ProjectGraphEdge[] = []
  ids.sort((a, b) => {
    const left = links.get(a), right = links.get(b)
    return (left?.seq ?? 0) - (right?.seq ?? 0) || (left?.start ?? 0) - (right?.start ?? 0) || a.localeCompare(b)
  })
  for (const id of ids) {
    if (!visible.has(id)) continue
    const parent = parents.get(id)
    if (parent === undefined) queue.push({ id, depth: 0 })
    else {
      const siblings = children.get(parent) ?? []
      siblings.push(id)
      children.set(parent, siblings)
    }
  }
  for (const { id, depth } of queue) {
    const row = byId.get(id)
    if (row === undefined) continue
    nodes.push({ id, title: row.displayTitle, parentId: parents.get(id), depth, updatedAt: row.updatedAt })
    for (const child of children.get(id) ?? []) {
      edges.push({ from: id, to: child })
      queue.push({ id: child, depth: depth + 1 })
    }
  }
  return { nodes, edges }
}

/**
 * Resolve a breadcrumb from the same edges the graph displays.
 * @param graph - ordered project forest.
 * @param id - current conversation.
 * @returns the ancestor titles followed by the conversation title.
 */
export function conversationPath(graph: ProjectGraph, id: SessionId): string | undefined {
  const byId = new Map(graph.nodes.map(node => [node.id, node]))
  const titles: string[] = []
  let current = byId.get(id)
  while (current !== undefined) {
    titles.push(current.title)
    current = current.parentId === undefined ? undefined : byId.get(current.parentId)
  }
  return titles.length ? `/${titles.reverse().join('/')}` : undefined
}

/**
 * Direct relations of one conversation.
 * @param graph - project graph.
 * @param id - the conversation to inspect.
 * @returns its derived and source conversations.
 */
export function relationsOf(graph: ProjectGraph, id: SessionId | undefined): ProjectRelations {
  if (id === undefined) return { forward: [], backward: [] }
  const byId = new Map(graph.nodes.map(node => [node.id, node]))
  const forward = graph.edges.filter(edge => edge.from === id).flatMap(edge => byId.get(edge.to) ?? [])
  const backward = graph.edges.filter(edge => edge.to === id).flatMap(edge => byId.get(edge.from) ?? [])
  return { forward, backward }
}

/** Column layout of the graph, one column per depth. */
export interface ProjectGraphLayout {
  readonly columns: readonly (readonly ProjectGraphNode[])[]
  readonly width: number
  readonly height: number
}

/** Geometry of one graph node inside the laid-out canvas. */
export interface ProjectGraphNodeBox {
  readonly node: ProjectGraphNode
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** Fixed node box and spacing of the graph canvas. */
const GRAPH_NODE_WIDTH = 176
const GRAPH_NODE_HEIGHT = 52
const GRAPH_COLUMN_GAP = 96
const GRAPH_ROW_GAP = 22
const GRAPH_PADDING = 28

/**
 * Lay the graph out in depth columns.
 * @param graph - project graph.
 * @returns columns, canvas size, and the box of every node.
 */
export function layoutProjectGraph(graph: ProjectGraph): ProjectGraphLayout & {
  readonly boxes: readonly ProjectGraphNodeBox[]
} {
  const columns: ProjectGraphNode[][] = []
  for (const node of graph.nodes) {
    while (columns.length <= node.depth) columns.push([])
    columns[node.depth]?.push(node)
  }
  const boxes: ProjectGraphNodeBox[] = []
  columns.forEach((column, columnIndex) => {
    column.forEach((node, rowIndex) => {
      boxes.push({
        node,
        x: GRAPH_PADDING + columnIndex * (GRAPH_NODE_WIDTH + GRAPH_COLUMN_GAP),
        y: GRAPH_PADDING + rowIndex * (GRAPH_NODE_HEIGHT + GRAPH_ROW_GAP),
        width: GRAPH_NODE_WIDTH,
        height: GRAPH_NODE_HEIGHT,
      })
    })
  })
  const widest = Math.max(1, ...columns.map(column => column.length))
  return {
    columns,
    boxes,
    width: GRAPH_PADDING * 2 + Math.max(1, columns.length) * GRAPH_NODE_WIDTH
      + Math.max(0, columns.length - 1) * GRAPH_COLUMN_GAP,
    height: GRAPH_PADDING * 2 + widest * GRAPH_NODE_HEIGHT + Math.max(0, widest - 1) * GRAPH_ROW_GAP,
  }
}
