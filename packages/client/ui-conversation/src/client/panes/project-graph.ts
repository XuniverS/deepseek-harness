/**
 * Project-conversation graph: the sessions of one working directory linked by
 * durable fork lineage. A child inherits its parent's context, so the line
 * between them is the context connection — forward from the source, backward
 * from the derived conversation.
 */
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'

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

/**
 * Build the graph of one project directory.
 * @param list - the sessions list snapshot.
 * @param cwd - the project working directory of the leftmost pane's session.
 * @returns nodes and lineage edges within the project, or an empty graph without a directory.
 */
export function buildProjectGraph(list: SessionListState, cwd: string | undefined): ProjectGraph {
  if (cwd === undefined || cwd === '') return { nodes: [], edges: [] }
  const rows = list.ids
    .flatMap(id => {
      const row = list.byId[id]
      return row === undefined ? [] : [row]
    })
    .filter(row => row.cwd === cwd && row.origin !== 'subagent' && !row.blank)
  const ids = new Set(rows.map(row => row.id))
  const edges: ProjectGraphEdge[] = []
  for (const row of rows) {
    if (row.parentId !== undefined && ids.has(row.parentId)) edges.push({ from: row.parentId, to: row.id })
  }
  const depth = new Map<SessionId, number>()
  for (const row of rows) depth.set(row.id, 0)
  // Longest-path relaxation bounded by the node count: lineage is a tree in
  // practice, and the bound keeps a hand-edited cyclic log from looping.
  for (let round = 0; round < rows.length; round++) {
    let changed = false
    for (const edge of edges) {
      const candidate = (depth.get(edge.from) ?? 0) + 1
      if (candidate > (depth.get(edge.to) ?? 0)) {
        depth.set(edge.to, candidate)
        changed = true
      }
    }
    if (!changed) break
  }
  const nodes = rows.map(row => ({
    id: row.id,
    title: row.displayTitle,
    parentId: row.parentId !== undefined && ids.has(row.parentId) ? row.parentId : undefined,
    depth: depth.get(row.id) ?? 0,
    updatedAt: row.updatedAt,
  }))
  nodes.sort((left, right) => left.depth - right.depth || left.updatedAt - right.updatedAt)
  return { nodes, edges }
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
export const GRAPH_NODE_WIDTH = 176
export const GRAPH_NODE_HEIGHT = 52
export const GRAPH_COLUMN_GAP = 96
export const GRAPH_ROW_GAP = 22
export const GRAPH_PADDING = 28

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
