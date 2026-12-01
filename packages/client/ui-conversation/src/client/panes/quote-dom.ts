/** Locate quotes in mounted transcript text without modifying React-owned markup. */
import type { QuoteAnchor, QuoteLink } from './quote-links.ts'

const SOURCE = '[data-text-interaction-source]'
const ROW = '[data-side-quote-seq]'
const THOUGHT = '[data-variant="think"]'
const HIDDEN = '[hidden], [inert], [data-turn-process-hidden="true"], [data-text-interaction-exclude]'

function sources(row: Element): HTMLElement[] {
  return [...row.querySelectorAll<HTMLElement>(SOURCE)].filter(source => source.closest(ROW) === row)
}

function thoughts(row: Element): HTMLElement[] {
  return [...row.querySelectorAll<HTMLElement>(THOUGHT)].filter(thought => thought.closest(ROW) === row)
}

function anchorSource(row: Element, anchor: QuoteAnchor): HTMLElement | undefined {
  if (anchor.region === undefined) return sources(row)[anchor.source]
  const { kind, index } = anchor.region
  if (kind === 'reasoning') return thoughts(row)[index]?.querySelector<HTMLElement>(SOURCE) ?? undefined
  return sources(row).filter(source => !source.closest(THOUGHT))[index]
}

function sourceOf(node: Node): HTMLElement | null {
  return (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>(SOURCE) ?? null
}

/**
 * Capture the offsets of a selection contained in one durable user or assistant message.
 * @param pane - originating pane.
 * @param selection - active document selection.
 * @returns the exact anchor and its visible range, if eligible.
 */
export function captureQuote(pane: HTMLElement, selection: Selection | null): { anchor: QuoteAnchor; range: Range } | undefined {
  if (selection === null || selection.rangeCount !== 1 || selection.isCollapsed) return undefined
  const range = selection.getRangeAt(0)
  const source = sourceOf(range.startContainer)
  if (source === null || source !== sourceOf(range.endContainer) || !pane.contains(source) || source.closest(HIDDEN)) return undefined
  const row = source.closest<HTMLElement>(ROW)
  if (row === null) return undefined
  const seq = Number(row.dataset.sideQuoteSeq)
  const turn = Number(row.dataset.chatTurn)
  const index = sources(row).indexOf(source)
  if (!Number.isSafeInteger(seq) || seq < 0 || !Number.isSafeInteger(turn) || turn < 0 || index < 0) return undefined
  const raw = range.toString()
  const text = selection.toString().trim()
  if (text === '' || text.length > 16_384 || raw.length === 0 || raw.length > 16_384) return undefined
  const before = range.cloneRange()
  before.setStart(source, 0)
  before.setEnd(range.startContainer, range.startOffset)
  const start = before.toString().length
  const thought = source.closest<HTMLElement>(THOUGHT)
  const region: NonNullable<QuoteAnchor['region']> = thought === null
    ? { kind: 'reply', index: sources(row).filter(item => !item.closest(THOUGHT)).indexOf(source) }
    : { kind: 'reasoning', index: thoughts(row).indexOf(thought) }
  return { anchor: { seq, turn, source: index, region, start, end: start + raw.length, raw, text }, range }
}

/**
 * Reconstruct a saved range only if its exact text still matches.
 * @param row - mounted row for the source message.
 * @param anchor - saved span.
 * @returns the DOM range or undefined if the source changed or is hidden.
 */
export function restoreQuote(row: Element, anchor: QuoteAnchor): Range | undefined {
  const source = anchorSource(row, anchor)
  if (source === undefined || source.closest(HIDDEN) || source.textContent.slice(anchor.start, anchor.end) !== anchor.raw) return undefined
  const doc = source.ownerDocument
  const walker = doc.createTreeWalker(source, NodeFilter.SHOW_TEXT)
  let cursor = 0
  let startNode: Node | undefined
  let startOffset = 0
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const end = cursor + (node.textContent?.length ?? 0)
    if (startNode === undefined && anchor.start < end) { startNode = node; startOffset = anchor.start - cursor }
    if (startNode !== undefined && anchor.end <= end) {
      const range = doc.createRange()
      range.setStart(startNode, startOffset)
      range.setEnd(node, anchor.end - cursor)
      return range
    }
    cursor = end
  }
  return undefined
}

/**
 * Find the range in its original message.
 * @param pane - transcript container.
 * @param anchor - saved span.
 * @returns the matching range if mounted.
 */
export function findQuote(pane: HTMLElement, anchor: QuoteAnchor): Range | undefined {
  for (const row of pane.querySelectorAll(`${ROW}[data-side-quote-seq="${anchor.seq}"]`)) {
    const range = restoreQuote(row, anchor)
    if (range !== undefined) return range
  }
  return undefined
}

/**
 * Ask the transcript to expand folds hiding the original quote after a backward navigation.
 * @param pane - transcript containing the source message.
 * @param anchor - saved excerpt to reveal.
 */
export function revealQuote(pane: HTMLElement, anchor: QuoteAnchor): void {
  for (const row of pane.querySelectorAll(`${ROW}[data-side-quote-seq="${anchor.seq}"]`)) {
    const source = anchorSource(row, anchor)
    const thought = anchor.region?.kind === 'reasoning' ? thoughts(row)[anchor.region.index] : undefined
    if (source === undefined && thought === undefined) continue
    if (source && source.textContent.slice(anchor.start, anchor.end) !== anchor.raw) continue
    const folded = (source ?? thought)?.closest('[hidden="until-found"]')
    folded?.dispatchEvent(new Event('beforematch', { bubbles: true }))
    if (source === undefined) thought?.querySelector<HTMLElement>('[data-disclosure-row][aria-expanded="false"]')?.click()
  }
}

/** A visible occurrence and the original quote edges attached to its text. */
export interface ProjectQuoteMatch {
  readonly range: Range
  readonly links: readonly QuoteLink[]
}

const EXCLUDED = HIDDEN + ', button, textarea, input, [contenteditable="true"], .katex-mathml, .sr-only'
const BLOCK = 'p, pre, li, th, td, h1, h2, h3, h4, h5, h6, blockquote, div'

/** Find project excerpts in the mounted conversation, including text split across inline elements.
 * @param pane - one conversation pane.
 * @param links - excerpt edges belonging to its project.
 * @returns visible occurrences with all corresponding side conversations.
 */
export function findProjectQuotes(pane: HTMLElement, links: readonly QuoteLink[]): ProjectQuoteMatch[] {
  const byText = new Map<string, QuoteLink[]>()
  for (const link of links) {
    const term = link.text.trim()
    if (term === '') continue
    const group = byText.get(term)
    if (group === undefined) byText.set(term, [link])
    else group.push(link)
  }
  const matches: ProjectQuoteMatch[] = []
  if (byText.size === 0) return matches
  for (const source of pane.querySelectorAll<HTMLElement>(SOURCE)) {
    if (source.closest(ROW) === null || source.closest(EXCLUDED)) continue
    const doc = source.ownerDocument
    const walker = doc.createTreeWalker(source, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
    let text = ''
    let spans: { node: Text; start: number; end: number }[] = []
    let previousBlock: Element | null = null
    const flush = (): void => {
      for (const [term, edges] of byText) {
        let spanIndex = 0
        for (let start = text.indexOf(term); start !== -1; start = text.indexOf(term, start + term.length)) {
          let first = spans[spanIndex]
          while (first && first.end <= start) first = spans[++spanIndex]
          if (!first) break
          let endIndex = spanIndex
          const end = start + term.length
          let last = first
          while (last.end < end && endIndex + 1 < spans.length) {
            endIndex++
            last = spans[endIndex] ?? last
          }
          if (first.start > start || last.end < end) continue
          const range = doc.createRange()
          range.setStart(first.node, start - first.start)
          range.setEnd(last.node, end - last.start)
          matches.push({ range, links: edges })
        }
      }
      spans = []
      text = ''
    }
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (node instanceof Element) {
        if (node.matches(EXCLUDED)) {
          flush()
        } else if (node.tagName === 'BR' && !node.closest(EXCLUDED)) {
          text += '\n'
        }
        continue
      }
      if (!(node instanceof Text) || node.length === 0 || node.parentElement?.closest(EXCLUDED)) continue
      const block = node.parentElement?.closest(BLOCK) ?? null
      if (previousBlock !== block && text !== '' && !text.endsWith('\n')) text += '\n'
      previousBlock = block
      const start = text.length
      text += node.data
      spans.push({ node, start, end: text.length })
    }
    flush()
  }
  return matches
}
