/** Follow a quote through nested conversations using a real Host and Chromium. */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Locator, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { launchWebScaffold, seedSession, selectedSessionFixture, type WebScaffold } from './scaffold.ts'
import { newEnglishPage } from './support.ts'

const fixture = fileURLToPath(new URL('../../../snapshots/web/seeded-history/session.jsonl', import.meta.url))
const rootTitle = 'Kubernetes introduction'
const terms = ['etcd', 'quorum', 'Raft', 'leader', 'snapshot']

async function askInSide(page: Page, pane: Locator, term: string): Promise<void> {
  const source = pane.locator('[data-side-quote-seq] [data-text-interaction-source]').filter({ hasText: terms.join(' ') }).first()
  await source.scrollIntoViewIfNeeded()
  const pointer = { pointerId: 1, pointerType: 'mouse', button: 0 }
  await source.dispatchEvent('pointerdown', { ...pointer, buttons: 1 })
  await source.evaluate((element, term) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    for (let text = walker.nextNode(); text !== null; text = walker.nextNode()) {
      const start = text.textContent?.indexOf(term) ?? -1
      if (start < 0) continue
      const range = document.createRange()
      range.setStart(text, start)
      range.setEnd(text, start + term.length)
      const selection = window.getSelection()!
      selection.removeAllRanges()
      selection.addRange(range)
      document.dispatchEvent(new Event('selectionchange'))
      return
    }
    throw new Error('Missing source text')
  }, term)
  await source.dispatchEvent('pointerup', { ...pointer, buttons: 0 })
  await page.getByRole('button', { name: 'Ask in side chat', exact: true }).click({ timeout: 10_000 })
}

describe('nested side chat references', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let replayDir: string

  beforeAll(async () => {
    replayDir = await mkdtemp(join(tmpdir(), 'dsh-side-reference-replay-'))
    const replayOverride = join(replayDir, 'reply.json')
    const reply = { type: 'text', text: 'Quorum confirmed.' }
    await writeFile(replayOverride, JSON.stringify([{ kind: 'chunks', chunks: [
      { type: 'block-start', index: 0, blockType: 'text' },
      { type: 'text-delta', index: 0, text: reply.text },
      { type: 'block-end', index: 0, block: reply },
      { type: 'finish', reason: { kind: 'stop' } },
    ] }]))
    scaffold = await launchWebScaffold({ replayFixture: join(replayDir, 'override-only.jsonl'), replayOverride })
    const raw = (await readFile(await selectedSessionFixture(fixture), 'utf8'))
      .replace('Use the read tool twice in one assistant message: read a.txt and b.txt. Then reply with the single word DONE and stop.', terms.join(' '))
    const root = await seedSession(scaffold, raw, 'side-reference-root')
    await seedSession(scaffold, raw, 'side-reference-peer')
    await scaffold.ctx.sessionController.rename({ sessionId: root, title: rootTitle })
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    await page.setViewportSize({ width: 1800, height: 850 })
    page.setDefaultTimeout(12_000)
    await page.goto(scaffold.authenticatedUrl)
    const group = page.getByRole('treeitem', { name: /Ungrouped/ })
    if (await group.getAttribute('aria-expanded') !== 'true') await group.click()
    await page.locator('[data-row-key="session:side-reference-root"]').click()
  })

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
    if (replayDir !== undefined) await rm(replayDir, { recursive: true, force: true })
  })

  it('keeps full title ancestry while sliding the visible panes and restores project references after reload', async () => {
    const primary = page.locator('[data-pane-primary]')
    const sides = page.locator('[data-pane-side]')
    const columns = page.getByRole('combobox', { name: 'Conversation columns' })
    expect(await columns.inputValue()).toBe('2')
    for (const [index, term] of terms.entries()) {
      if (index === 2) await columns.selectOption('3')
      if (index === 3) await columns.selectOption('4')
      await askInSide(page, index === 0 ? primary : sides.last(), term)
      await expect.poll(() => page.locator('[data-pane-path]').textContent()).toBe('/' + [rootTitle, ...terms.slice(0, index + 1)].join('/'))
      await expect.poll(() => sides.count()).toBe([1, 1, 2, 3, 3][index])
      await expect.poll(() => sides.last().locator('[data-composer-quote]').textContent()).toContain(term)
    }
    const last = sides.last()
    const input = last.locator('[data-composer-input]')
    await input.press('End')
    await input.pressSequentially('Explain this term.')
    await last.getByRole('button', { name: 'Send message' }).click()
    await last.getByText('Quorum confirmed.', { exact: true }).waitFor({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Project graph', exact: true }).click()
    const graph = page.locator('[data-project-graph]')
    await expect.poll(() => graph.locator('svg g').filter({ hasText: 'snapshot' }).count()).toBeGreaterThan(0)
    expect(await graph.locator('path[role="button"]').count()).toBe(terms.length)
    await graph.locator('path[role="button"][aria-label="quorum"]').focus()
    await page.keyboard.press('Enter')
    await graph.getByRole('button', { name: /Go to source/ }).click()
    await expect.poll(() => page.evaluate(() => [...CSS.highlights.keys()].some(key => key.endsWith('-source')))).toBe(true)
    await page.reload()
    const peer = page.locator('[data-row-key="session:side-reference-peer"]')
    const group = page.getByRole('treeitem', { name: /Ungrouped/ })
    if (await group.getAttribute('aria-expanded') !== 'true') await group.click()
    await peer.click()
    const highlighted = () => primary.evaluate(element => Array.from(CSS.highlights.values()).flatMap(highlight =>
      Array.from(highlight).filter(range => element.contains(range.startContainer)).map(range => range.toString())))
    await expect.poll(highlighted).toEqual(expect.arrayContaining(terms))
  })
})
