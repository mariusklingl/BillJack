import { cva } from 'class-variance-authority';
import { Check, Info, TriangleAlert, X } from 'lucide-react';
import { AlertDialog, Dialog as RadixDialog } from 'radix-ui';
import {
  createContext,
  useContext,
  useRef,
  type ComponentProps,
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { uiText } from '../../i18n/de.ts';
import { cn } from '../../lib/cn.ts';
import { Button, IconButton, type ButtonProps } from '../Button/index.ts';
import { Icon } from '../Icon/index.ts';

// confirm = Radix AlertDialog (a decision about something irreversible: no closing by the scrim,
// no close button). form = Radix Dialog (1–4 fields that belong to the current screen).
// Composition instead of one prop bag: Dialog (root) · DialogTrigger · DialogContent ·
// DialogFooter · DialogSection / DialogList / DialogItem. DialogPanel is the pure look.

/** True inside DialogContent: the footer's cancel button then closes the real dialog. */
const InsideContent = createContext(false);

type Variant = 'confirm' | 'form';
const VariantContext = createContext<Variant>('confirm');

export type DialogProps = {
  /** `confirm`: irreversible actions, no close button. `form`: fields, with close button. */
  variant?: Variant;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
};

/** Root. Focus is trapped; closing returns focus to the trigger. */
export function Dialog({ variant = 'confirm', children, ...root }: DialogProps) {
  const Root = variant === 'confirm' ? AlertDialog.Root : RadixDialog.Root;
  return (
    <VariantContext value={variant}>
      <Root {...root}>{children}</Root>
    </VariantContext>
  );
}

export function DialogTrigger(props: ComponentProps<typeof RadixDialog.Trigger>) {
  const variant = useContext(VariantContext);
  const Trigger = variant === 'confirm' ? AlertDialog.Trigger : RadixDialog.Trigger;
  return <Trigger {...props} />;
}

const panelVariants = cva(
  'relative flex max-h-full max-w-full flex-col rounded-panel border-hairline border-line bg-surface-raised text-body text-default shadow-overlay',
  {
    variants: { size: { md: 'w-dialog', sm: 'w-dialog-sm' } },
    defaultVariants: { size: 'md' },
  },
);

export type DialogPanelProps = Omit<ComponentProps<'div'>, 'title'> & {
  title: string;
  /** One or two sentences: the object and the consequence. */
  description?: ReactNode;
  /** `critical`: warning icon before the title; the main action is a critical button. */
  tone?: 'default' | 'critical';
  size?: 'md' | 'sm';
  /** Close button in the head (form variant). */
  onClose?: (() => void) | undefined;
  closeSlot?: ReactNode;
  footer?: ReactNode;
  /** The real dialog passes Radix' Title / Description here to wire `aria-labelledby` / `-describedby`. */
  titleAs?: ComponentType<ComponentProps<'h2'>> | 'h2';
  descriptionAs?: ComponentType<ComponentProps<'p'>> | 'p';
};

/** The look of a dialog without the floating logic (the gallery shows it on an inline scrim). */
export function DialogPanel({
  title,
  description,
  tone = 'default',
  size,
  onClose,
  closeSlot,
  footer,
  titleAs: TitleTag = 'h2',
  descriptionAs: DescriptionTag = 'p',
  className,
  children,
  ...rest
}: DialogPanelProps) {
  return (
    <div {...rest} className={cn(panelVariants({ size }), className)}>
      <div className="flex items-start gap-3 px-6 pb-3 pt-5">
        <TitleTag className="text-section m-0 flex min-w-0 flex-1 items-center gap-2">
          {tone === 'critical' ? (
            <Icon icon={TriangleAlert} size="lg" className="flex-none text-status-critical" />
          ) : null}
          <span className="min-w-0">{title}</span>
        </TitleTag>
        {closeSlot ??
          (onClose ? (
            <IconButton
              variant="quiet"
              size="sm"
              icon={X}
              label={uiText('close')}
              onClick={onClose}
              className="-me-2 -mt-0.5"
            />
          ) : null)}
      </div>
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-6 pb-5">
        {description ? <DescriptionTag className="m-0">{description}</DescriptionTag> : null}
        {children}
      </div>
      {footer}
    </div>
  );
}

export type DialogContentProps = Omit<
  DialogPanelProps,
  'onClose' | 'closeSlot' | 'titleAs' | 'descriptionAs'
> & {
  /** The main action is running: Esc and the close button do nothing, `aria-busy` is set. */
  busy?: boolean;
};

/**
 * The dialog: scrim and panel in a portal. First focus goes to the first field, else to the main
 * action of a confirmation (`data-dialog-initial`), else to Radix' default (cancel). ⌘↵ / Ctrl↵
 * triggers the main action (not for `tone="critical"`).
 */
export function DialogContent({ busy = false, onKeyDown, ...panel }: DialogContentProps) {
  const variant = useContext(VariantContext);
  const confirm = variant === 'confirm';
  const Portal = confirm ? AlertDialog.Portal : RadixDialog.Portal;
  const Overlay = confirm ? AlertDialog.Overlay : RadixDialog.Overlay;
  const Content = confirm ? AlertDialog.Content : RadixDialog.Content;
  const Title = confirm ? AlertDialog.Title : RadixDialog.Title;
  const Description = confirm ? AlertDialog.Description : RadixDialog.Description;
  const Close = confirm ? AlertDialog.Cancel : RadixDialog.Close;
  const ref = useRef<HTMLDivElement>(null);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    onKeyDown?.(event);
    if (
      event.key === 'Enter' &&
      (event.metaKey || event.ctrlKey) &&
      panel.tone !== 'critical' &&
      !busy
    ) {
      const main = ref.current?.querySelector<HTMLElement>('[data-dialog-main]');
      if (main && main.getAttribute('aria-disabled') !== 'true') {
        event.preventDefault();
        main.click();
      }
    }
  }

  return (
    <InsideContent value>
      <Portal>
        <Overlay className="fixed inset-0 z-scrim bg-scrim data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
        <div className="pointer-events-none fixed inset-0 z-dialog flex items-center justify-center overflow-y-auto p-8">
          <Content
            ref={ref}
            aria-busy={busy || undefined}
            onKeyDown={handleKeyDown}
            onEscapeKeyDown={(event) => {
              if (busy) event.preventDefault();
            }}
            onOpenAutoFocus={(event) => {
              const target =
                ref.current?.querySelector<HTMLElement>('input, textarea, [role=combobox]') ??
                ref.current?.querySelector<HTMLElement>('[data-dialog-initial]');
              if (target) {
                event.preventDefault();
                target.focus();
              }
            }}
            className="pointer-events-auto flex max-h-full max-w-full data-[state=closed]:animate-fade-out data-[state=open]:animate-rise-in"
            asChild
          >
            <DialogPanel
              {...panel}
              titleAs={Title}
              descriptionAs={Description}
              closeSlot={
                confirm ? null : (
                  <Close asChild>
                    <IconButton
                      variant="quiet"
                      size="sm"
                      icon={X}
                      label={uiText('close')}
                      disabled={busy}
                      className="-me-2 -mt-0.5"
                    />
                  </Close>
                )
              }
            />
          </Content>
        </div>
      </Portal>
    </InsideContent>
  );
}

export type DialogFooterProps = {
  /** Quiet hint at the left: why the main action is not available yet. */
  note?: ReactNode;
  /** Label of the cancel button; Cancel always sits left of the main action. Default "Abbrechen". */
  cancelLabel?: string;
  confirm: {
    label: string;
    icon?: ButtonProps['icon'];
    /** Shown on the button; ⌘↵ is wired by DialogContent. Not for critical dialogs. */
    shortcut?: string;
    loading?: boolean;
    /** The action cannot run yet: `aria-disabled`, so the reason in `note` stays reachable. */
    disabled?: boolean;
    onClick?: () => void;
    type?: 'button' | 'submit';
    form?: string;
  };
  tone?: 'default' | 'critical';
};

/** Cancel (Esc) and the main action at the right, the main action last. */
export function DialogFooter({
  note,
  cancelLabel = uiText('cancelEsc'),
  confirm,
  tone = 'default',
}: DialogFooterProps) {
  const variant = useContext(VariantContext);
  const inside = useContext(InsideContent);
  const Cancel = variant === 'confirm' ? AlertDialog.Cancel : RadixDialog.Close;
  const loading = confirm.loading === true;
  const blocked = confirm.disabled === true || loading;
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 border-t-hairline border-line px-6 py-4">
      {note ? (
        <span className="text-meta me-auto inline-flex items-center gap-1.5 text-muted">
          {note}
        </span>
      ) : null}
      {inside ? (
        <Cancel asChild>
          <Button variant="secondary" disabled={loading}>
            {cancelLabel}
          </Button>
        </Cancel>
      ) : (
        <Button variant="secondary" disabled={loading}>
          {cancelLabel}
        </Button>
      )}
      <Button
        variant={tone === 'critical' ? 'critical' : 'primary'}
        icon={confirm.icon}
        shortcut={tone === 'critical' ? undefined : confirm.shortcut}
        loading={loading}
        aria-disabled={confirm.disabled ? true : undefined}
        type={confirm.type ?? 'button'}
        form={confirm.form}
        data-dialog-main=""
        data-dialog-initial={tone === 'critical' || confirm.disabled ? undefined : ''}
        onClick={() => {
          if (!blocked) confirm.onClick?.();
        }}
      >
        {confirm.label}
      </Button>
    </div>
  );
}

/** A labelled block in the body: a caps label and a list or fields. */
export function DialogSection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-caps m-0 text-hint">{label}</h3>
      {children}
    </section>
  );
}

export function DialogList({ children, ...rest }: ComponentProps<'ul'>) {
  return (
    <ul {...rest} className={cn('m-0 flex list-none flex-col gap-2 p-0', rest.className)}>
      {children}
    </ul>
  );
}

const ITEM_ICON = { ok: Check, missing: TriangleAlert, info: Info } as const;
const ITEM_TONE = {
  ok: 'text-status-positive',
  missing: 'text-status-warning',
  info: 'text-muted',
} as const;

/** One check point: `ok` (done), `missing` (the word "fehlt" carries it, not the colour), `info`. */
export function DialogItem({
  status = 'info',
  children,
  action,
}: {
  status?: 'ok' | 'missing' | 'info';
  children: ReactNode;
  /** For `missing`: the way forward, usually a text button "Ergänzen". */
  action?: ReactNode;
}) {
  return (
    <li className="flex items-start gap-2">
      <Icon icon={ITEM_ICON[status]} className={cn('mt-0.5 flex-none', ITEM_TONE[status])} />
      <span className="min-w-0 flex-1">
        {children}
        {status === 'ok' ? <span className="sr-only"> – {uiText('statusOk')}</span> : null}
      </span>
      {action}
    </li>
  );
}
