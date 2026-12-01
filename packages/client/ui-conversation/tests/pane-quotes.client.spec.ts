// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import { captureQuote, findProjectQuotes, findQuote, revealQuote } from '../src/client/panes/quote-dom.ts'
import { decodeQuoteLink, readQuoteRecords, saveQuoteRecord } from '../src/client/panes/quote-links.ts'

function fixture(): HTMLElement {
  const pane = document.createElement('section')
  pane.innerHTML = '<div data-side-quote-seq="42" data-chat-turn="4"><div data-text-interaction-source>same <a href="https://example.test/">same</a> ending</div></div>'
    + '<div data-side-quote-seq="43" data-chat-turn="5"><div data-text-interaction-source>same same ending</div></div>'
  document.body.replaceChildren(pane)
  return pane
}

function selectLink(pane: HTMLElement) {
  const node = pane.querySelector('a')!.firstChild!
  const range = document.createRange()
  range.setStart(node, 0)
  range.setEnd(node, 4)
  const selection = document.getSelection()!
  selection.removeAllRanges()
  selection.addRange(range)
  return selection
}

beforeEach(() => { localStorage.clear() })

describe('side-chat excerpts', () => {
  it('reopens an exact occurrence after storage round-trip without touching the external link', () => {
    const pane = fixture()
    const selection = selectLink(pane)
    const { anchor } = captureQuote(pane, selection)!
    expect(anchor).toMatchObject({ seq: 42, turn: 4, start: 5, end: 9, text: 'same' })
    const parent = SessionId('main')
    saveQuoteRecord(localStorage, { state: 'confirmed', link: { ...anchor, parent, child: SessionId('first') } })
    saveQuoteRecord(localStorage, { state: 'confirmed', link: { ...anchor, parent, child: SessionId('second') } })
    const links = [...readQuoteRecords(localStorage).values()].flatMap(record => record.state === 'confirmed' ? [record.link] : [])
    expect(links.map(link => link.child)).toEqual(['first', 'second'])
    const reopened = fixture()
    const range = findQuote(reopened, links[0]!)!
    expect(range.startContainer.parentElement).toBe(reopened.querySelector('a'))
    expect(range.toString()).toBe('same')
  })

  it('does not relink to identical text in another message or apply a stale anchor', () => {
    const pane = fixture()
    const { anchor } = captureQuote(pane, selectLink(pane))!
    pane.querySelector('a')!.textContent = 'edit'
    expect(findQuote(pane, anchor)).toBeUndefined()
    pane.querySelector('[data-side-quote-seq="42"]')?.remove()
    expect(findQuote(pane, anchor)).toBeUndefined()
    expect(decodeQuoteLink({ ...anchor, end: 99, parent: 'main', child: 'first' })).toBeUndefined()
  })

  it('links visible mentions across conversations and keeps their original message anchors', () => {
    const pane = fixture()
    const { anchor } = captureQuote(pane, selectLink(pane))!
    const first = { ...anchor, parent: SessionId('root'), child: SessionId('first') }
    const second = { ...anchor, parent: SessionId('other'), child: SessionId('second') }
    const target = pane.querySelector('[data-side-quote-seq="43"] [data-text-interaction-source]')!
    target.innerHTML = 'sa<b>me</b><span hidden>same</span><button>same</button>'
      + '<span data-text-interaction-exclude>same</span>'
    const matches = findProjectQuotes(pane, [first, second])
    expect(matches.map(match => match.range.toString())).toEqual(['same', 'same', 'same'])
    expect(matches.every(match => match.links[0] === first && match.links[1] === second)).toBe(true)
    expect(matches[2]?.range.endContainer.parentElement?.tagName).toBe('B')
    expect(findQuote(pane, first)?.startContainer.parentElement?.tagName).toBe('A')
    expect(pane.querySelector('a')?.getAttribute('href')).toBe('https://example.test/')
  })

  it('keeps project mentions out of collapsed rows and separates hidden text', () => {
    const pane = fixture()
    const { anchor } = captureQuote(pane, selectLink(pane))!
    const link = { ...anchor, parent: SessionId('root'), child: SessionId('first') }
    pane.querySelector('[data-side-quote-seq="42"]')?.setAttribute('data-turn-process-hidden', 'true')
    pane.querySelector('[data-side-quote-seq="43"] [data-text-interaction-source]')!.innerHTML =
      'sa<span hidden>hidden</span>me <a href="#">same</a>'
    expect(findProjectQuotes(pane, [link]).map(match => match.range.startContainer.parentElement?.tagName)).toEqual(['A'])
  })

  it('does not load an edge with missing conversation identities', () => {
    const pane = fixture()
    const { anchor } = captureQuote(pane, selectLink(pane))!
    expect(decodeQuoteLink({ ...anchor, parent: '', child: 'first' })).toBeUndefined()
    expect(decodeQuoteLink({ ...anchor, parent: 'root', child: '  ' })).toBeUndefined()
  })

  it('keeps an answer source stable when reasoning collapses and restores previous excerpt records', () => {
    const pane = fixture()
    const row = pane.querySelector('[data-side-quote-seq="42"]')!
    row.insertAdjacentHTML('afterbegin', '<div data-variant="think"><div data-text-interaction-source>reason</div></div>')
    const { anchor } = captureQuote(pane, selectLink(pane))!
    row.querySelector('[data-variant="think"]')!.replaceChildren()
    expect(findQuote(pane, anchor)?.toString()).toBe('same')
    const legacy = { seq: 42, turn: 4, source: 0, start: 5, end: 9, raw: 'same', text: 'same' }
    expect(findQuote(pane, legacy)?.toString()).toBe('same')
  })

  it('opens the source reasoning disclosure and its searchable group on an explicit backward jump', () => {
    const pane = fixture()
    const row = pane.querySelector<HTMLElement>('[data-side-quote-seq="42"]')!
    const thought = document.createElement('div')
    thought.dataset.variant = 'think'
    const source = pane.querySelector('[data-text-interaction-source]')!
    row.insertBefore(thought, source)
    thought.append(source)
    const { anchor } = captureQuote(pane, selectLink(pane))!
    const toggle = document.createElement('button')
    toggle.dataset.disclosureRow = ''
    toggle.setAttribute('aria-expanded', 'false')
    toggle.onclick = () => { thought.replaceChildren(source) }
    thought.replaceChildren(toggle)
    row.setAttribute('hidden', 'until-found')
    row.addEventListener('beforematch', () => { row.removeAttribute('hidden') })
    expect(findQuote(pane, anchor)).toBeUndefined()
    revealQuote(pane, anchor)
    expect(findQuote(pane, anchor)?.toString()).toBe('same')
  })

  it('rejects cross-message selections and selections outside this pane', () => {
    const pane = fixture()
    const selection = selectLink(pane)
    const range = selection.getRangeAt(0)
    const other = pane.querySelector('[data-side-quote-seq="43"] [data-text-interaction-source]')!.firstChild!
    range.setEnd(other, 4)
    expect(captureQuote(pane, selection)).toBeUndefined()
    expect(captureQuote(document.createElement('section'), selectLink(pane))).toBeUndefined()
  })
})
