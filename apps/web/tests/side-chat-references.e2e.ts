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
const replyText = 'Side reply covering ' + terms.join(' ') + '.'

function highlights(pane: Locator): Promise<string[]> {
  return pane.evaluate(element => Array.from(CSS.highlights.values()).flatMap(highlight =>
    Array.from(highlight).filter(range => element.contains(range.startContainer)).map(range => range.toString())))
}

async function askInSide(page: Page, pane: Locator, term: string): Promise<void> {
  const source = pane.locator('[data-side-quote-seq] [data-text-interaction-source]').filter({ hasText: terms.join(' ') }).last()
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
    const oneTurn = fileURLToPath(new URL('../../../snapshots/web/message-feedback-protocol/session.jsonl', import.meta.url))
    const template = await readFile(await selectedSessionFixture(oneTurn), 'utf8')
    const reply = { type: 'text', text: replyText }
    const stream = [
      { type: 'block-start', index: 0, blockType: 'text' },
      { type: 'text-delta', index: 0, text: replyText },
      { type: 'block-end', index: 0, block: reply },
      { type: 'finish', reason: { kind: 'stop' } },
    ].map(chunk => ({ type: 'chunk', time: 0, chunk }))
    const replayFixture = join(replayDir, 'one-side-question.jsonl')
    const rows = template.trim().split('\n').map((line) => {
      const row = JSON.parse(line)
      if (row.type === 'assistant/message') {
        row.data.message.content = [reply]
        row.data.stream = stream
      }
      return JSON.stringify(row)
    })
    await writeFile(replayFixture, rows.join('\n') + '\n')
    scaffold = await launchWebScaffold({ replayFixture, replayChildFixtures: terms.slice(1).map(() => replayFixture) })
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
    await askInSide(page, primary, terms[0]!)
    const draft = sides.last().locator('[data-composer-card]')
    await page.getByRole('button', { name: 'Project graph', exact: true }).click()
    const draftGraph = page.locator('[data-project-graph]')
    await draftGraph.waitFor()
    expect(await draftGraph.locator('path[role="button"]').count()).toBe(0)
    await draftGraph.getByRole('button', { name: 'Close graph' }).click()
    await draft.getByRole('button', { name: '1 selected text excerpt' }).click()
    await draft.getByRole('button', { name: 'Remove excerpt' }).click()
    expect(await draft.getByRole('button', { name: '1 selected text excerpt' }).count()).toBe(0)
    expect(await highlights(primary)).not.toContain(terms[0])
    await page.getByRole('button', { name: 'Close side', exact: true }).click()
    for (const [index, term] of terms.entries()) {
      if (index === 2) await columns.selectOption('3')
      if (index === 3) await columns.selectOption('4')
      await askInSide(page, index === 0 ? primary : sides.last(), term)
      await expect.poll(() => page.locator('[data-pane-path]').textContent()).toBe('/' + [rootTitle, ...terms.slice(0, index + 1)].join('/'))
      await expect.poll(() => sides.count()).toBe([1, 1, 2, 3, 3][index])
      const child = sides.last()
      const card = child.locator('[data-composer-card]')
      const chip = card.getByRole('button', { name: '1 selected text excerpt' })
      await chip.click()
      await card.getByText(term, { exact: true }).waitFor()
      await chip.press('Escape')
      expect(await chip.getAttribute('aria-expanded')).toBe('false')
      expect(await child.locator('[data-side-quote-seq]').count()).toBe(0)
      const parentPane = index < 2 ? primary : sides.nth(await sides.count() - 2)
      expect(await highlights(parentPane)).not.toContain(term)
      const input = card.locator('[data-composer-input]')
      await input.fill('Explain ' + term + '.')
      await card.getByRole('button', { name: 'Send message' }).click()
      await child.getByText(replyText, { exact: true }).waitFor({ timeout: 25_000 })
      await card.getByRole('button', { name: 'Source excerpt' }).waitFor()
      await expect.poll(() => highlights(parentPane)).toContain(term)
      expect(await child.getByText('Explain ' + term + '.', { exact: true }).count()).toBe(1)
    }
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
    await expect.poll(() => highlights(primary)).toEqual(expect.arrayContaining(terms))
  })
})
