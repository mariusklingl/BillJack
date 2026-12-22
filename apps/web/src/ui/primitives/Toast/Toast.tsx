import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { Toast as RadixToast } from 'radix-ui';
import { useEffect } from 'react';
import { uiText } from '../../i18n/de.ts';
import { cn } from '../../lib/cn.ts';
import { Button, IconButton } from '../Button/index.ts';
import { Icon } from '../Icon/index.ts';
import {
  dismissToast,
  STAY_MS,
  useToasts,
  type ToastEntry,
  type ToastTone,
} from './toast-store.ts';

const TONE_ICON = { positive: CircleCheck, info: Info, critical: CircleAlert } as const;
const TONE_COLOR = {
  positive: 'text-status-positive',
  info: 'text-status-info',
  critical: 'text-status-critical',
} as const;
const TONE_LINE = {
  positive: 'border-status-positive-line',
  info: 'border-status-info-line',
  critical: 'border-status-critical-line',
} as const;

export type ToastViewProps = {
  tone?: ToastTone;
  title: string;
  description?: string | undefined;
  onUndo?: (() => void) | undefined;
  /** Shows the ⌘Z hint (only the newest toast with undo). */
  showShortcut?: boolean;
  action?: { label: string; onClick: () => void } | undefined;
  onClose?: (() => void) | undefined;
  /** Length of the remaining-time line in ms; omit for none (errors, the gallery). */
  duration?: number | undefined;
  /** Share of the remaining-time line to show statically (gallery). */
  className?: string;
};

/** The look of one toast. Used by the Toaster and shown by the gallery in the flow. */
export function ToastView({
  tone = 'positive',
  title,
  description,
  onUndo,
  showShortcut = true,
  action,
  onClose,
  duration,
  className,
}: ToastViewProps) {
  const timer = duration !== undefined && duration < STAY_MS;
  return (
    <div
      className={cn(
        'group relative flex w-toast max-w-full items-start gap-3 overflow-hidden rounded-panel border-hairline bg-surface-raised py-3 pe-3 ps-4 text-body text-default shadow-overlay',
        TONE_LINE[tone],
        className,
      )}
    >
      <Icon icon={TONE_ICON[tone]} className={cn('mt-0.5 flex-none', TONE_COLOR[tone])} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="m-0 font-semibold">{title}</p>
        {description ? <p className="text-meta m-0 text-muted">{description}</p> : null}
        {action ? (
          <div className="pt-1">
            <Button variant="quiet" size="sm" onClick={action.onClick} className="-ms-3">
              {action.label}
            </Button>
          </div>
        ) : null}
      </div>
      {onUndo ? (
        <Button
          variant="quiet"
          size="sm"
          onClick={onUndo}
          shortcut={showShortcut ? '⌘Z' : undefined}
        >
          {uiText('toastUndo')}
        </Button>
      ) : null}
      {onClose ? (
        <IconButton
          variant="quiet"
          size="sm"
          icon={X}
          label={uiText('toastClose')}
          onClick={onClose}
        />
      ) : null}
      {timer ? (
        <span
          aria-hidden="true"
          style={{ '--toast-duration': `${String(duration)}ms` }}
          className="absolute inset-x-0 bottom-0 h-0.5 animate-toast-timer bg-line-strong motion-reduce:hidden"
        />
      ) : null}
    </div>
  );
}

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

function ToastItem({
  entry,
  newestUndoId,
}: {
  entry: ToastEntry;
  newestUndoId: number | undefined;
}) {
  const undo = entry.onUndo;
  return (
    <RadixToast.Root
      type={entry.tone === 'critical' ? 'foreground' : 'background'}
      duration={entry.duration}
      onOpenChange={(open) => {
        if (!open) dismissToast(entry.id);
      }}
      className="data-[state=closed]:animate-fade-out data-[state=open]:animate-rise-in"
    >
      <ToastView
        tone={entry.tone}
        title={entry.title}
        description={entry.description}
        onUndo={
          undo
            ? () => {
                undo();
                dismissToast(entry.id);
              }
            : undefined
        }
        showShortcut={entry.id === newestUndoId}
        action={entry.action}
        onClose={() => {
          dismissToast(entry.id);
        }}
        duration={entry.duration}
      />
    </RadixToast.Root>
  );
}

/**
 * Once in the app shell. Shows the toasts from `toast()`: newest at the bottom, at most three,
 * F8 jumps into the stack, ⌘Z undoes the newest undoable one. Never takes the focus.
 */
export function Toaster() {
  const entries = useToasts();
  const newestUndo = [...entries].reverse().find((entry) => entry.onUndo);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (
        event.key.toLowerCase() === 'z' &&
        (event.metaKey || event.ctrlKey) &&
        !event.shiftKey &&
        !isEditable(event.target) &&
        newestUndo?.onUndo
      ) {
        event.preventDefault();
        newestUndo.onUndo();
        dismissToast(newestUndo.id);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [newestUndo]);

  return (
    <RadixToast.Provider swipeDirection="right" label={uiText('toastRegion')}>
      {entries.map((entry) => (
        <ToastItem key={entry.id} entry={entry} newestUndoId={newestUndo?.id} />
      ))}
      <RadixToast.Viewport className="fixed bottom-6 right-6 z-toast m-0 flex list-none flex-col gap-2 p-0 outline-none" />
    </RadixToast.Provider>
  );
}
