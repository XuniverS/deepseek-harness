// @vitest-environment jsdom
import { Context } from '@deepseek-ai/cordis'
import { TestSessions } from '@deepseek-ai/dsh-client-test-runtime'
import { SessionId, SessionSeq } from '@deepseek-ai/dsh-session/types'
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest'
import { PaneDeck } from '../src/client/panes/deck.ts'
import { buildProjectGraph } from '../src/client/panes/project-graph.ts'
import type { SessionEventLikeEntry } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionRequestId } from '@deepseek-ai/dsh-api-session-controller/types'
import type { MessageId } from '@deepseek-ai/dsh-llm/types'

const parent = SessionId('root'), child = SessionId('child')
const anchor = { seq: 4, turn: 1, source: 0, start: 0, end: 4, raw: 'etcd', text: 'etcd' }
const link = { ...anchor, parent, child }
const key = 'dsh.side-chat.quotes.v1.' + child

function human(seq: number, text: string, rpcId = 'request'): SessionEventLikeEntry {
  return { type: 'event', event: { type: 'user/message', surfaceOp: 'append', time: seq, seq: SessionSeq(seq),
    data: { role: 'user', source: { kind: 'user', rpcId: rpcId as SessionRequestId }, id: 'message' as MessageId, content: [{ type: 'text', text }] } } }
}

async function fixture(events: readonly SessionEventLikeEntry[] = []) {
  const ctx = new Context()
  const sessions = new TestSessions(async (op) => { await op() }, ctx)
  await sessions.add({ id: parent, summary: { cwd: '/p' } })
  await sessions.add({ id: child, events, summary: { cwd: '/p', parentId: parent, origin: 'side' },
    session: { rename: async title => ({ ok: true, value: { title, seq: SessionSeq(6) } }), loadThrough: async () => {} } })
  vi.spyOn(sessions, 'fork').mockResolvedValue(child)
  const retain = vi.spyOn(sessions, 'retain')
  const deck = new PaneDeck(sessions, undefined, undefined, undefined, async () => ({ records: events, hasMore: false }))
  deck.reconcileMain(parent)
  onTestFinished(async () => { deck.dispose(); await sessions.disposeScopes(); await ctx.fiber.dispose() })
  return { deck, sessions, retain }
}

beforeEach(() => { localStorage.clear() })

it('stages only the selected source, survives reload, and confirms exactly once after acceptance', async () => {
  const initial = await fixture()
  await initial.deck.openSide(parent, anchor)
  const { deck, sessions } = await fixture()
  expect(deck.store.getSnapshot().pendingQuotes).toEqual([link])
  expect(deck.store.getSnapshot().quotes).toEqual([])
  expect(buildProjectGraph(sessions.list.getSnapshot(), '/p', [], deck.store.getSnapshot().unlinkedChildren).edges).toEqual([])
  expect(deck.prepareQuote(child, '   ')).toBeUndefined()
  expect(deck.prepareQuote(parent, 'other')).toBeUndefined()
  const rejected = deck.prepareQuote(child, 'Why?')!
  expect(rejected.text).toBe('> etcd\n\nWhy?')
  rejected.started('failed')
  rejected.failed()
  expect(deck.store.getSnapshot().quotes).toEqual([])
  const retry = deck.prepareQuote(child, 'Second question')!
  retry.started('retry')
  deck.openSession(child, parent)
  deck.closeSession(child)
  retry.accepted()
  retry.accepted()
  expect(deck.prepareQuote(child, 'again')).toBeUndefined()
  const restored = await fixture()
  expect(restored.deck.store.getSnapshot()).toMatchObject({ quotes: [link], pendingQuotes: [], unlinkedChildren: [] })
})

it('explicit close and removing a pending card survive reload without creating a fork fallback edge', async () => {
  const { deck } = await fixture()
  await deck.openSide(parent, anchor)
  deck.closeSession(child)
  expect(deck.store.getSnapshot().pendingQuotes).toEqual([])
  expect(deck.prepareQuote(child, 'unrelated')).toBeUndefined()
  const restored = await fixture()
  restored.deck.faceOf().clearPending(child)
  expect(restored.deck.store.getSnapshot()).toMatchObject({ pendingQuotes: [], quotes: [], unlinkedChildren: [child] })
})

it('recovers an interrupted send by the accepted request identity in the target conversation', async () => {
  const { deck } = await fixture()
  await deck.openSide(parent, anchor)
  const lost = deck.prepareQuote(child, 'Why?')!
  lost.started('original')
  lost.failed()
  deck.prepareQuote(child, 'Try after disconnect')!.started('second')
  const recovered = await fixture([human(1, '> etcd\n\nWhy?', 'original'), human(9, '> etcd\n\nWhy?', 'different')])
  expect(recovered.deck.store.getSnapshot().quotes).toEqual([])
  const accepted = await fixture([human(9, '> etcd\n\nWhy?', 'original')])
  await vi.waitFor(() => { expect(accepted.deck.store.getSnapshot().quotes).toEqual([link]) })
})

it('keeps a historical quoted question and hides an inherited or quote-only legacy message', async () => {
  localStorage.setItem(key, JSON.stringify(link))
  const unused = await fixture([human(2, '> etcd\n\nInherited'), human(6, '> etcd')])
  await vi.waitFor(() => { expect(unused.deck.store.getSnapshot().unlinkedChildren).toEqual([child]) })
  expect(unused.deck.store.getSnapshot().quotes).toEqual([])
  localStorage.setItem(key, JSON.stringify(link))
  const used = await fixture([human(2, 'read'), human(7, '> etcd\n\nWhy?')])
  await vi.waitFor(() => { expect(used.deck.store.getSnapshot().quotes).toEqual([link]) })
  expect(localStorage.getItem(key)).toBe(JSON.stringify(link))
  expect(used.retain).not.toHaveBeenCalled()
})

it('opens the visible ancestor when a historical selection came from inherited side-chat text', async () => {
  const { deck, sessions } = await fixture([{ type: 'event', event: {
    type: 'session/end-seed', seq: SessionSeq(8), time: 8, data: { inherited: true },
  } }])
  const nested = SessionId('nested')
  await sessions.add({ id: nested, summary: { origin: 'side', parentId: child } })
  deck.faceOf().openSource({ ...anchor, parent: child, child: nested })
  await vi.waitFor(() => { expect(deck.store.getSnapshot().jump?.link.parent).toBe(parent) })
})
