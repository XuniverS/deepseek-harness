/** Window bar above the conversation pane deck: leftmost pane identity and its session path. */
import type { ReactNode } from 'react'
import {
  Button, IconBranchOutlineRegular, IconCloseOutlineRegular, IconCopyOutlineRegular,
  IconLayersOutlineRegular, StateDot, Tooltip, useClipboardCopy,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { PaneColumns } from './deck.ts'
import css from './PaneTopBar.module.css'

/** Inputs of the deck's window bar. */
export interface PaneTopBarProps {
  /** Title of the leftmost conversation, absent while none is open. */
  readonly primaryTitle: string | undefined
  /** Title path of the most recently opened conversation. */
  readonly primaryPath: string | undefined
  readonly columns: PaneColumns
  readonly onColumns: (value: PaneColumns) => void
  /** Number of panes including the leftmost one. */
  readonly paneCount: number
  /** Side conversations still being prepared. */
  readonly opening: boolean
  /** Last side-chat creation failure. */
  readonly error: string | undefined
  /** Whether the project graph overlay is open. */
  readonly graphOpen: boolean
  readonly onNewSide: () => void
  readonly onToggleGraph: () => void
  readonly onCloseAll: () => void
  readonly onDismissError: () => void
  readonly t: TranslateNS<'conversation.panes'>
}

/**
 * Render the bar that names the leftmost pane and shows its session path.
 * @param props - identity, path, pane count, and gestures.
 * @returns the deck header row.
 */
export function PaneTopBar(props: PaneTopBarProps): ReactNode {
  const path = props.primaryPath ?? ''
  const { copied, onCopy } = useClipboardCopy(path)
  const hasPath = props.primaryPath !== undefined
  return (
    <header className={css.bar} data-pane-top-bar>
      <div className={css.identity}>
        <span className={css.badge}>{props.t('bar.primary')}</span>
        <span className={css.title}>{props.primaryTitle ?? props.t('bar.noSession')}</span>
      </div>
      <div className={css.pathRow}>
        {hasPath
          ? <span className={css.path} title={path} data-pane-path>{path}</span>
          : <span className={css.pathMissing}>{props.t('bar.pathUnavailable')}</span>}
        {hasPath && (
          <Tooltip label={copied ? props.t('bar.copied') : props.t('bar.copyPath')} side="bottom" delayMs={400}>
            <Button
              size="sm"
              variant="ghost"
              className={css.iconButton}
              aria-label={props.t('bar.copyPath')}
              onClick={onCopy}
            >
              <IconCopyOutlineRegular size={15} />
            </Button>
          </Tooltip>
        )}
      </div>
      <div className={css.actions}>
        {props.opening && (
          <span className={css.preparing} role="status">
            <StateDot state="ongoing" size={12} />
            {props.t('bar.preparing')}
          </span>
        )}
        <label className={css.columns}>
          <select aria-label={props.t('bar.columns')} value={props.columns}
            onChange={(event) => { props.onColumns(Number(event.target.value) as PaneColumns) }}>
            {([2, 3, 4] as const).map(value => <option value={value} key={value}>
              {props.t('bar.columnCount', { count: value })}
            </option>)}
          </select>
        </label>
        {props.paneCount > 1 && (
          <Button size="sm" variant="ghost" className={css.closePane} onClick={props.onCloseAll}>
            <IconCloseOutlineRegular size={14} />
            {props.t('bar.closeAll')}
          </Button>
        )}
        <Tooltip label={props.t('bar.graphHint')} side="bottom" delayMs={400}>
          <Button
            size="sm"
            variant={props.graphOpen ? 'outline' : 'ghost'}
            icon={<IconLayersOutlineRegular size={15} />}
            onClick={props.onToggleGraph}
            aria-pressed={props.graphOpen}
          >
            {props.t('bar.graph')}
          </Button>
        </Tooltip>
        <Tooltip label={props.t('bar.newSideHint')} side="bottom" delayMs={400}>
          <Button
            size="sm"
            variant="outline"
            icon={<IconBranchOutlineRegular size={15} />}
            onClick={props.onNewSide}
            disabled={props.primaryTitle === undefined || props.opening}
          >
            {props.t('bar.newSide')}
          </Button>
        </Tooltip>
      </div>
      {props.error !== undefined && (
        <div className={css.error} role="alert" onClick={props.onDismissError}>
          {props.t('bar.error', { message: props.error })}
        </div>
      )}
    </header>
  )
}
