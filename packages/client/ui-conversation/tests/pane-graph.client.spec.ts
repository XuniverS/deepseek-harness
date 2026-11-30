import { describe, expect, it } from 'vitest'
import type { SessionListState, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import {
  buildProjectGraph, layoutProjectGraph, relationsOf,
} from '../src/client/panes/project-graph.ts'
import { sessionStorePath } from '../src/client/panes/pane-paths.ts'

function row(id: string, extra: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id: id as SessionId,
    displayTitle: id,
    running: false,
    retainedBy: {},
    blank: false,
    updatedAt: 1,
    ...extra,
  }
}

function list(rows: readonly SessionSummary[]): SessionListState {
  return {
    ids: rows.map(item => item.id),
    byId: Object.fromEntries(rows.map(item => [item.id, item])) as SessionListState['byId'],
    phase: 'ready',
    projectionsBySession: {},
  }
}

describe('project conversation graph', () => {
  it('links forks inside the same project and ignores subagents, blanks, and foreign directories', () => {
    const state = list([
      row('a', { cwd: '/proj', displayTitle: 'Root' }),
      row('b', { cwd: '/proj', parentId: 'a' as SessionId, displayTitle: 'Side' }),
      row('c', { cwd: '/proj', parentId: 'b' as SessionId, displayTitle: 'Nested' }),
      row('sub', { cwd: '/proj', parentId: 'a' as SessionId, origin: 'subagent' }),
      row('blank', { cwd: '/proj', parentId: 'a' as SessionId, blank: true }),
      row('other', { cwd: '/elsewhere', parentId: 'a' as SessionId }),
    ])
    const graph = buildProjectGraph(state, '/proj')
    expect(graph.nodes.map(node => node.id)).toEqual(['a', 'b', 'c'])
    expect(graph.edges).toEqual([
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
    ])
    expect(graph.nodes.find(node => node.id === 'c')?.depth).toBe(2)
  })

  it('separates derived conversations from their sources', () => {
    const graph = buildProjectGraph(list([
      row('a', { cwd: '/proj' }),
      row('b', { cwd: '/proj', parentId: 'a' as SessionId }),
      row('c', { cwd: '/proj', parentId: 'a' as SessionId }),
    ]), '/proj')
    expect(relationsOf(graph, 'a' as SessionId).forward.map(node => node.id)).toEqual(['b', 'c'])
    expect(relationsOf(graph, 'a' as SessionId).backward).toEqual([])
    expect(relationsOf(graph, 'b' as SessionId).backward.map(node => node.id)).toEqual(['a'])
    expect(relationsOf(graph, undefined)).toEqual({ forward: [], backward: [] })
  })

  it('lays nodes out in one column per lineage depth', () => {
    const graph = buildProjectGraph(list([
      row('a', { cwd: '/proj' }),
      row('b', { cwd: '/proj', parentId: 'a' as SessionId }),
      row('c', { cwd: '/proj', parentId: 'a' as SessionId }),
    ]), '/proj')
    const layout = layoutProjectGraph(graph)
    expect(layout.columns.map(column => column.length)).toEqual([1, 2])
    const a = layout.boxes.find(box => box.node.id === 'a')!
    const b = layout.boxes.find(box => box.node.id === 'b')!
    expect(b.x).toBeGreaterThan(a.x)
    expect(layout.width).toBeGreaterThan(0)
    expect(layout.height).toBeGreaterThan(0)
  })
})

describe('session store path', () => {
  it('mirrors the host project directory and session segment', () => {
    expect(sessionStorePath('/Users/dev/proj', 'sess-1' as SessionId)).toBe('~/.dsh/sessions/--Users-dev-proj--/sess-1')
    expect(sessionStorePath(undefined, 'sess-1' as SessionId)).toBe('~/.dsh/sessions/_no-cwd/sess-1')
  })
})
