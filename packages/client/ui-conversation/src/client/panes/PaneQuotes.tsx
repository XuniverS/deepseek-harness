/** Pane-local excerpt gestures and non-destructive transcript highlights. */
import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { IconPaperclipOutlineRegular, IconCloseOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { createPortal } from 'react-dom'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { InjectFace, PropsLocale, PropsRuntime, TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { PaneDeckFace, PaneDeckState } from './deck.ts'
import { captureQuote, findProjectQuotes, findQuote, revealQuote } from './quote-dom.ts'
import type { QuoteLink } from './quote-links.ts'
import css from './PaneQuotes.module.css'

type Menu = { x: number; y: number; links: readonly QuoteLink[] }

/**
 * Show excerpt links in their project and scroll backward links to the exact saved occurrence.
 * @param props - mounted pane, project excerpts and titles, and navigation callbacks.
 * @returns the menu for the selected highlight.
 */
export function PaneQuotes({ pane, sessionId, panes, quotes, titles, jump, t }: {
  pane: RefObject<HTMLElement | null>
  sessionId: SessionId | undefined
  panes: PaneDeckFace
  quotes: readonly QuoteLink[]
  titles: ReadonlyMap<SessionId, string>
  jump: PaneDeckState['jump']
  t: TranslateNS<'conversation.panes'>
}) {
  const [menu, setMenu] = useState<Menu>()
  const name = `dsh-side-quote-${useId().replace(/[^a-z0-9-]/gi, '')}`
  const lastJump = useRef<number | undefined>(undefined)
  useEffect(() => {
    const root = pane.current
    if (root === null || sessionId === undefined || quotes.length === 0) return
    const doc = root.ownerDocument
    const view = doc.defaultView
    if (view === null) return
    const supported = typeof Highlight !== 'undefined' && typeof CSS !== 'undefined' && 'highlights' in CSS
    const style = doc.createElement('style')
    if (supported) {
      style.textContent = `::highlight(${name}) { background-color: #a578ed59; text-decoration: underline dotted #9371c4; }
        ::highlight(${name}-source) { background-color: #a578ed8c; text-decoration: underline solid #7855ab; }`
      doc.head.append(style)
    }
    let matches: ReturnType<typeof findProjectQuotes> = []
    let pending: number | undefined
    const refresh = (): void => {
      pending = undefined
      matches = findProjectQuotes(root, quotes)
      // A formatted excerpt can differ from its browser-visible transcript projection.
      for (const link of quotes) {
        if (link.parent !== sessionId) continue
        const range = findQuote(root, link)
        if (range !== undefined) matches.push({ range, links: [link] })
      }
      if (supported) {
        const highlights = new Highlight()
        for (const { range } of matches) highlights.add(range)
        CSS.highlights.set(name, highlights)
      }
      if (jump?.link.parent !== sessionId) return
      const range = findQuote(root, jump.link)
      const element = range?.startContainer.parentElement
      if (range === undefined || !element) {
        if (lastJump.current !== jump.serial) revealQuote(root, jump.link)
        return
      }
      if (supported) CSS.highlights.set(name + '-source', new Highlight(range))
      if (lastJump.current === jump.serial) return
      element.scrollIntoView({ block: 'center', inline: 'nearest' })
      const viewport = element.closest('[data-chat-flow]')?.parentElement
      const position = range.getClientRects()[0]
      if (viewport && position) viewport.scrollTop += position.top - viewport.getBoundingClientRect().top - viewport.clientHeight / 2
      lastJump.current = jump.serial
    }
    const observer = new MutationObserver((records) => {
      if (pending !== undefined) return
      const transcriptChanged = records.some((record) => {
        const container = record.target instanceof Element ? record.target : record.target.parentElement
        if (container?.closest('[data-chat-flow], [data-side-quote-seq]')) return true
        return [...record.addedNodes, ...record.removedNodes].some(node => node instanceof Element
          && (node.matches('[data-side-quote-seq]') || node.querySelector('[data-side-quote-seq]') !== null))
      })
      if (transcriptChanged) pending = view.requestAnimationFrame(refresh)
    })
    observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true,
      attributeFilter: ['hidden', 'inert', 'data-text-interaction-source', 'data-side-quote-seq', 'data-turn-process-hidden'] })
    refresh()
    const openLinks = (event: MouseEvent): void => {
      if (event.button !== 0 || doc.getSelection()?.isCollapsed === false || !(event.target instanceof Element)
        || event.target.closest('a, button, [role="link"], [contenteditable]')) return
      const source = event.target.closest('[data-text-interaction-source]')
      if (source === null) return
      const found = new Map<SessionId, QuoteLink>()
      for (const { range, links } of matches) {
        if (!source.contains(range.startContainer)) continue
        if (![...range.getClientRects()].some(rect => event.clientX >= rect.left && event.clientX <= rect.right
          && event.clientY >= rect.top && event.clientY <= rect.bottom)) continue
        for (const link of links) found.set(link.child, link)
      }
      if (found.size === 0) return
      setMenu({ links: [...found.values()], x: Math.max(8, Math.min(event.clientX, view.innerWidth - 270)),
        y: Math.max(8, Math.min(event.clientY + 8, view.innerHeight - 180)) })
    }
    const clear = (event: Event): void => {
      if (!event.composedPath().some(node => node instanceof Element && node.hasAttribute('data-side-quote-menu'))) setMenu(undefined)
    }
    const key = (event: KeyboardEvent): void => { if (event.key === 'Escape') setMenu(undefined) }
    root.addEventListener('click', openLinks)
    doc.addEventListener('pointerdown', clear, true)
    doc.addEventListener('scroll', clear, true)
    doc.addEventListener('keydown', key)
    return () => {
      observer.disconnect()
      root.removeEventListener('click', openLinks)
      doc.removeEventListener('pointerdown', clear, true)
      doc.removeEventListener('scroll', clear, true)
      doc.removeEventListener('keydown', key)
      if (pending !== undefined) view.cancelAnimationFrame(pending)
      if (supported) {
        CSS.highlights.delete(name)
        CSS.highlights.delete(name + '-source')
      }
      style.remove()
    }
  }, [pane, sessionId, quotes, jump, name])

  if (menu === undefined || sessionId === undefined || pane.current === null) return null
  return createPortal(<div className={css.menu} data-side-quote-menu="" style={{ left: menu.x, top: menu.y }}>
    {menu.links.map(link => (
      <div key={link.child} className={css.relation}>
        <button type="button" onClick={() => { panes.openSource(link); setMenu(undefined) }}>
          {t('quote.source')} · {titles.get(link.parent) || link.text}
        </button>
        {link.child !== sessionId && <button type="button" onClick={() => { panes.openSession(link.child, sessionId); setMenu(undefined) }}>
          {t('graph.open')} · {titles.get(link.child) || link.text}
        </button>}
      </div>
    ))}
  </div>, pane.current.ownerDocument.body)
}

type QuoteActions = InjectFace<{ panes: PaneDeckFace; hooks: { paneDeck: PaneDeckFace['state'] } }>

type SelectionActions = QuoteActions & InjectFace<{
  quoteLabel: () => string
  hooks: { interactionIds: ObservableSnapshot<readonly string[]> }
}>

/** Native text-action surface extended with a side-chat action. */
export function SideQuoteSelection({ sessionId, panes, usePaneDeck, useInteractionIds, quoteLabel,
  readText, clearSelection, dismiss, inputActions, useSession, t }:
  PropsRuntime<'conversation.chat.text-interaction'> & PropsLocale<'conversation.panes'> & SelectionActions) {
  const writable = useSession(session => !session.removed && (session.subagent === null || session.subagent.address.mode === 'continuable'))
  const canDerive = useSession(session => !session.removed && session.subagent === null)
  const nativeQuote = useInteractionIds(ids => ids.includes('quote'))
  const opening = usePaneDeck(state => state.opening)
  const selection = document.getSelection()
  const node = selection?.anchorNode
  const element = node instanceof Element ? node : node?.parentElement
  const pane = element?.closest<HTMLElement>('[data-pane-primary], [data-pane-side]')
  const captured = pane === null || pane === undefined ? undefined : captureQuote(pane, selection)
  if (!writable) return null
  return <div className={css.selectionActions}>
    {nativeQuote && <button type="button" onPointerDown={(event) => { event.preventDefault() }} onClick={() => {
      const text = readText()
      if (text === null) { dismiss(); return }
      if (inputActions.insertQuote(text)) { clearSelection(); dismiss() }
    }}>{quoteLabel()}</button>}
    {canDerive && pane && captured !== undefined && <button type="button" disabled={opening > 0}
      onPointerDown={(event) => { event.preventDefault() }} onClick={() => {
        const text = readText()
        const current = captureQuote(pane, pane.ownerDocument.getSelection())
        if (!text || text.length > 16_384 || current === undefined
          || current.anchor.seq !== captured.anchor.seq || current.anchor.source !== captured.anchor.source
          || current.anchor.start !== captured.anchor.start || current.anchor.raw !== captured.anchor.raw) {
          dismiss()
          return
        }
        clearSelection()
        dismiss()
        panes.openSide(sessionId, { ...current.anchor, text })
      }}>{t('quote.ask')}</button>}
  </div>
}

/** Keep the selected excerpt with the question and offer the backlink after submission. */
export function SideQuoteCard({ sessionId, panes, usePaneDeck, t }: PropsRuntime<'conversation.input.context'>
  & PropsLocale<'conversation.panes'> & QuoteActions) {
  const pending = usePaneDeck(state => state.pendingQuotes.find(candidate => candidate.child === sessionId))
  const confirmed = usePaneDeck(state => state.quotes.find(candidate => candidate.child === sessionId))
  const [expanded, setExpanded] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const previewId = useId()
  const excerpt = pending ?? confirmed
  if (excerpt === undefined) return null
  return <div className={css.excerpt} data-composer-context onKeyDown={(event) => {
    if (event.key === 'Escape' && expanded) {
      event.stopPropagation()
      setExpanded(false)
      trigger.current?.focus()
    }
  }}>
    <button ref={trigger} type="button" className={css.excerptChip} aria-expanded={expanded}
      aria-controls={expanded ? previewId : undefined} onClick={() => { setExpanded(value => !value) }}>
      <IconPaperclipOutlineRegular size={14} />
      {pending === undefined ? t('quote.confirmed') : t('quote.selected', { count: 1 })}
    </button>
    {expanded && <div id={previewId} className={css.excerptPreview}>
      <blockquote>{excerpt.text}</blockquote>
      {pending !== undefined
        ? <button type="button" className={css.excerptAction} onClick={() => { setExpanded(false); panes.clearPending(sessionId) }}>
          <IconCloseOutlineRegular size={13} />{t('quote.remove')}
        </button>
        : confirmed !== undefined && <button type="button" className={css.excerptAction} onClick={() => { panes.openSource(confirmed) }}>
          {t('quote.source')}
        </button>}
    </div>}
  </div>
}
