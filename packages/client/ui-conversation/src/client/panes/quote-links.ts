/** Locally persisted links from an exact transcript excerpt to its derived Session. */
import { SessionId } from '@deepseek-ai/dsh-session/types'

/** UTF-16 offsets into one rendered text source of one committed message. */
export interface QuoteAnchor {
  readonly seq: number
  readonly turn: number
  readonly source: number
  /** Stable ordinal among reply blocks or reasoning disclosures, when captured by a multi-column client. */
  readonly region?: { readonly kind: 'reply' | 'reasoning'; readonly index: number }
  readonly start: number
  readonly end: number
  readonly raw: string
  readonly text: string
}

/** A project edge identified by its child Session. */
export interface QuoteLink extends QuoteAnchor {
  readonly parent: SessionId
  readonly child: SessionId
}

const PREFIX = 'dsh.side-chat.quotes.v1.'

/**
 * Decode a local edge record without allowing corrupted offsets to mark other text.
 * @param value - untrusted stored record.
 * @returns the validated edge or undefined.
 */
export function decodeQuoteLink(value: unknown): QuoteLink | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const row = value as Record<string, unknown>
  const pos = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
  const { seq, turn, source, start, end, raw, text, parent, child } = row
  if (!pos(seq) || !pos(turn) || !pos(source) || !pos(start) || !pos(end) || end <= start
    || typeof raw !== 'string' || raw.length !== end - start || raw.length > 16_384
    || typeof text !== 'string' || text.trim() === '' || text.length > 16_384
    || typeof parent !== 'string' || parent.trim() === '' || typeof child !== 'string' || child.trim() === '' || parent === child) return undefined
  const edge = { seq, turn, source, start, end, raw, text, parent: SessionId(parent), child: SessionId(child) }
  const region = row.region
  if (region === undefined) return edge
  if (typeof region !== 'object' || region === null || !('kind' in region) || !('index' in region)
    || (region.kind !== 'reply' && region.kind !== 'reasoning') || !pos(region.index)) return undefined
  return { ...edge, region: { kind: region.kind, index: region.index } }
}

/**
 * Read side-chat edges saved by this client, ignoring unrelated storage and invalid records.
 * @param storage - profile's browser storage.
 * @returns valid links; each child has at most one link.
 */
export function readQuoteLinks(storage: Storage): readonly QuoteLink[] {
  const links: QuoteLink[] = []
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index)
    if (key === null || !key.startsWith(PREFIX)) continue
    let value: unknown
    try { value = JSON.parse(storage.getItem(key) ?? 'null') }
    catch { continue }
    const link = decodeQuoteLink(value)
    if (link !== undefined && key === PREFIX + link.child) links.push(link)
  }
  return links
}

/**
 * Save the source excerpt for one derived conversation.
 * @param storage - profile storage.
 * @param link - edge from source to child.
 */
export function saveQuoteLink(storage: Storage, link: QuoteLink): void {
  storage.setItem(PREFIX + link.child, JSON.stringify(link))
}
