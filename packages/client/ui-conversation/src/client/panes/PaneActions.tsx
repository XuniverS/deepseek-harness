/** Header buttons on every conversation pane: derive a side chat, or close this side pane. */
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { PaneDeckState } from './deck.ts'
import type { ReactNode } from 'react'
import { Button, IconBranchOutlineRegular, IconCloseOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './PaneActions.module.css'

/** Action face injected into the side-chat header button. */
export interface SideChatActionInjected {
  /** Fork a side chat from this pane's conversation. */
  readonly openSide: () => void
}

/** Action face injected into the close-pane header button. */
export interface ClosePaneActionInjected {
  /** Whether this conversation occupies a side pane. */
  readonly hooks: { paneDeck: ObservableSnapshot<PaneDeckState> }
  /** Close this pane. */
  readonly close: () => void
}

/** Props of the side-chat header entry. */
export type SideChatActionProps =
  & PropsRuntime<'conversation.session.header.actions'>
  & InjectFace<SideChatActionInjected>
  & PropsLocale<'conversation.panes'>

/** Props of the close-pane header entry. */
export type ClosePaneActionProps =
  & PropsRuntime<'conversation.session.header.actions'>
  & InjectFace<ClosePaneActionInjected>
  & PropsLocale<'conversation.panes'>

/**
 * Header entry that starts a side chat from the displayed conversation.
 * @param props - injected fork gesture and copy.
 * @returns the header button.
 */
export function SideChatAction({ openSide, t }: SideChatActionProps): ReactNode {
  return (
    <Tooltip label={t('action.sideHint')} side="bottom" delayMs={400}>
      <Button
        size="sm"
        variant="ghost"
        icon={<IconBranchOutlineRegular size={16} />}
        aria-label={t('action.side')}
        data-pane-action="side-chat"
        onClick={openSide}
      >
        {t('action.side')}
      </Button>
    </Tooltip>
  )
}

/**
 * Header entry that closes the side pane showing the conversation.
 * @param props - injected pane state and close gesture and copy.
 * @returns the close button on a side pane, otherwise nothing.
 */
export function ClosePaneAction({ usePaneDeck, sessionId, close, t }: ClosePaneActionProps): ReactNode {
  const side = usePaneDeck(state => state.panes.some(pane => pane.sessionId === sessionId))
  if (!side) return null
  return (
    <Tooltip label={t('action.close')} side="bottom" delayMs={400}>
      <Button
        size="sm"
        variant="ghost"
        className={css.close}
        aria-label={t('action.close')}
        data-pane-action="close"
        onClick={close}
      >
        <IconCloseOutlineRegular size={16} />
      </Button>
    </Tooltip>
  )
}
