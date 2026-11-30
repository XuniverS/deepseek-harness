/** Root-scoped main occupant; the deck binds the current and side Session conversations. */
import { PaneDeck, type PaneDeckProps } from '../panes/PaneDeck.tsx'
import type {} from '../contract/slots.ts'

/**
 * Render the conversation deck.
 * @param props - main-slot inputs, the Conversation renderer, deck face, and copy.
 * @returns the deck subtree.
 */
export function ConversationPanel(props: PaneDeckProps) {
  return <PaneDeck {...props} />
}
