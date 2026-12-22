import { CircleCheck, ListFilter, Sparkles, X } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';
import { Amount } from '../../primitives/Amount/index.ts';
import { Badge } from '../../primitives/Badge/index.ts';
import { Button, IconButton } from '../../primitives/Button/index.ts';
import { Icon } from '../../primitives/Icon/index.ts';
import { Kbd } from '../../primitives/Kbd/index.ts';
import type { Suggestion } from './suggestion.ts';
import { suggestionText } from './SuggestionCard.messages.ts';

// A suggestion from a rule or the AI: what, how sure, where from, why, what follows – and two
// buttons. Rule and AI suggestions are built the same. Measures: components/SuggestionCard –
// border hairline `accent`, radius-panel, surface raised, padding space-4 × space-4.5, gap
// space-3.5, label text-caps hint, consequence text-meta muted; compact: one row, buttons sm.

export type SuggestionCardState = 'open' | 'accepting' | 'accepted';

export type SuggestionCardProps = Omit<ComponentProps<'div'>, 'children'> & {
  suggestion: Suggestion;
  variant?: 'card' | 'compact';
  state?: SuggestionCardState;
  onAccept?: () => void;
  onReject?: () => void;
  onUndo?: () => void;
  /** The sentence after accepting ("RE-2044 ist bezahlt."). */
  doneText?: string;
  /** compact: this row is the chosen one – its main action is primary. */
  active?: boolean;
};

const LABEL = {
  match: 'labelMatch',
  category: 'labelCategory',
  contact: 'labelContact',
  text: 'labelText',
  receipt: 'labelReceipt',
} as const;

export function SuggestionCard({
  suggestion,
  variant = 'card',
  state = 'open',
  onAccept,
  onReject,
  onUndo,
  doneText,
  active = true,
  className,
  ...rest
}: SuggestionCardProps) {
  const { kind, confidence, source, subject, reason, consequence } = suggestion;
  const match = kind === 'match';
  const accepted = state === 'accepted';
  const busy = state === 'accepting';
  const acceptWord = suggestionText(match ? 'acceptMatch' : 'acceptOther');
  const rejectWord = suggestionText(kind === 'category' ? 'rejectOther' : 'reject');
  const badge = accepted ? (
    <Badge tone="positive" icon={CircleCheck}>
      {suggestionText(match ? 'doneMatch' : 'doneOther')}
    </Badge>
  ) : (
    <Badge
      tone={confidence === 'certain' ? 'positive' : 'accent'}
      variant={variant === 'compact' ? 'plain' : 'outline'}
      icon={CircleCheck}
    >
      {suggestionText(confidence)}
    </Badge>
  );
  const sourceMark = (
    <span className="inline-flex items-center gap-1 text-meta text-hint">
      <Icon icon={source === 'ai' ? Sparkles : ListFilter} size="sm" />
      {suggestionText(source === 'ai' ? 'sourceAi' : 'sourceRule')}
    </span>
  );
  const amount =
    subject.amount === undefined ? null : (
      <span className="inline-flex items-baseline gap-2">
        <Amount
          value={subject.amount}
          size="strong"
          {...(subject.currency ? { currency: subject.currency } : {})}
        />
        {subject.amountSecondary === undefined ? null : (
          <Amount value={subject.amountSecondary} size="table" weight="regular" />
        )}
      </span>
    );

  if (variant === 'compact') {
    return (
      <div
        {...rest}
        data-state={state}
        className={cn(
          'flex flex-wrap items-center gap-x-3 gap-y-1 rounded-panel border-hairline bg-surface-raised py-2 ps-3 pe-2 transition-colors duration-confirm ease-confirm',
          accepted ? 'border-line' : 'border-accent',
          className,
        )}
      >
        {badge}
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-body font-semibold">{subject.title}</span>
          {subject.detail ? (
            <span className="truncate text-meta text-muted">{subject.detail}</span>
          ) : null}
        </div>
        {amount}
        {accepted ? (
          <>
            {doneText ? <span className="text-meta text-status-positive">{doneText}</span> : null}
            {onUndo ? (
              <Button variant="quiet" size="sm" onClick={onUndo}>
                {suggestionText('undo')}
              </Button>
            ) : null}
          </>
        ) : (
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant={active ? 'primary' : 'secondary'}
              loading={busy}
              onClick={onAccept}
            >
              {acceptWord}
            </Button>
            <IconButton
              variant="quiet"
              size="sm"
              icon={X}
              label={suggestionText('rejectIcon')}
              disabled={busy}
              onClick={onReject}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      {...rest}
      data-state={state}
      className={cn(
        'flex flex-col gap-3.5 rounded-panel border-hairline bg-surface-raised px-4 py-4 transition-colors duration-confirm ease-confirm',
        accepted ? 'border-line' : 'border-accent',
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-caps text-hint">{suggestionText(LABEL[kind])}</span>
        {badge}
        {sourceMark}
      </div>
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col">
          <span className="text-body font-semibold">{subject.title}</span>
          {subject.detail ? <span className="text-meta text-muted">{subject.detail}</span> : null}
        </div>
        {amount}
      </div>
      {accepted ? (
        <div className="flex flex-wrap items-center gap-3">
          {doneText ? (
            <p className="m-0 flex items-center gap-1.5 text-body text-status-positive">
              <Icon icon={CircleCheck} size="sm" />
              {doneText}
            </p>
          ) : null}
          {onUndo ? (
            <Button variant="quiet" size="sm" onClick={onUndo}>
              {suggestionText('undo')} <Kbd>⌘Z</Kbd>
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          <p className="m-0 text-body">
            <span className="text-muted">{suggestionText('reason')} </span>
            {reason}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" loading={busy} shortcut="↵" onClick={onAccept}>
              {acceptWord}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={onReject}>
              {rejectWord}
            </Button>
          </div>
          {consequence ? <p className="m-0 text-meta text-muted">{consequence}</p> : null}
        </>
      )}
    </div>
  );
}
