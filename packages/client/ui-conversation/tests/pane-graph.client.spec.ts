import { describe, expect, it } from 'vitest'
import type { SessionListState, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import {
  buildProjectGraph, conversationPath, layoutProjectGraph, relationsOf,
} from '../src/client/panes/project-graph.ts'
import type { QuoteLink } from '../src/client/panes/quote-links.ts'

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
    byId: Object.fromEntries(rows.map(item => [item.id, item])),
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

  it('hides inherited-only sides and archived leaves while keeping the lineage of submitted sides', () => {
    const side = (id: string, parentId: string, promptAt: number, updatedAt: number): SessionSummary =>
      row(id, {
        cwd: '/proj',
        origin: 'side',
        parentId: parentId as SessionId,
        updatedAt,
        projectionValues: { sessionListMetadata: { blank: false, lastPromptAt: promptAt } },
      })
    const state = list([
      row('root', { cwd: '/proj' }),
      row('archived-leaf', { cwd: '/proj' }),
      side('discarded', 'root', 10, 20),
      side('discarded-child', 'discarded', 10, 30),
      side('source', 'root', 10, 40),
      side('submitted', 'source', 50, 50),
      side('imported', 'root', 60, 60),
      row('unknown-side', { cwd: '/proj', origin: 'side', parentId: 'root' as SessionId }),
    ])
    const graph = buildProjectGraph(state, '/proj', [], [], {
      archivedSessionIds: ['root', 'archived-leaf'] as SessionId[],
    })
    expect(graph.nodes.map(node => node.id)).toEqual(['root', 'imported', 'source', 'unknown-side', 'submitted'])
    expect(graph.edges).toEqual([
      { from: 'root', to: 'imported' },
      { from: 'root', to: 'source' },
      { from: 'root', to: 'unknown-side' },
      { from: 'source', to: 'submitted' },
    ])
    const withDraft = buildProjectGraph(state, '/proj', [], [], { activeDraftId: 'discarded-child' as SessionId })
    expect(conversationPath(withDraft, 'discarded-child' as SessionId)).toBe('/root/discarded/discarded-child')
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

describe('conversation title paths', () => {
  it('uses exact excerpt links to order siblings and reconstruct renamed ancestors', () => {
    const links = ['z', 'b', 'leaf'].map((child, index): QuoteLink => ({
      parent: (child === 'leaf' ? 'z' : 'a') as SessionId, child: child as SessionId,
      seq: index + 1, turn: index, source: 0, start: 0, end: 1, raw: 'x', text: 'x',
    }))
    const state = list([
      row('b', { cwd: '/proj', displayTitle: 'Later' }), row('z', { cwd: '/proj', displayTitle: 'etcd' }),
      row('leaf', { cwd: '/proj', displayTitle: 'Raft', blank: true }), row('a', { cwd: '/proj', displayTitle: 'K8s' }),
    ])
    const graph = buildProjectGraph(state, '/proj', links)
    expect(graph.nodes.map(node => node.id)).toEqual(['a', 'z', 'b', 'leaf'])
    expect(conversationPath(graph, 'leaf' as SessionId)).toBe('/K8s/etcd/Raft')
    expect(relationsOf(graph, 'z' as SessionId).backward[0]?.id).toBe('a')
  })

  it('breaks cycles deterministically, including self references', () => {
    const rows = ['b', 'c', 'a', 'self'].map((id, index) => row(id, {
      cwd: '/proj', parentId: ['a', 'b', 'c', 'self'][index] as SessionId,
    }))
    const graph = buildProjectGraph(list(rows), '/proj')
    expect(graph).toEqual(buildProjectGraph(list(rows.reverse()), '/proj'))
    expect(graph.edges).toEqual([{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }])
    expect(conversationPath(graph, 'c' as SessionId)).toBe('/a/b/c')
    expect(conversationPath(graph, 'self' as SessionId)).toBe('/self')
  })
})
