import { X } from 'lucide-react';
import { Dialog as RadixDialog } from 'radix-ui';
import {
  useId,
  useRef,
  type ComponentProps,
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { uiText } from '../../i18n/de.ts';
import { cn } from '../../lib/cn.ts';
import { IconButton } from '../Button/index.ts';

// A panel that slides in from the right: detail of a list entry or editing a master record,
// without leaving the list. Radix Dialog (modal, focus trapped, Esc closes). Composition instead of
// one prop bag: Sheet (root) · SheetTrigger · SheetContent (portal) · SheetSection. SheetPanel is
// the pure look. Measures: components/Sheet/styles.css – width size-sheet (480), full height,
// raised surface, hairline at the left, shadow-overlay, no radius; head 20 × 24, body 20 × 24
// with space-6 between sections, footer 16 × 24; only the body scrolls.
//
// Motion: the panel slides in and out over duration-move (`animate-sheet-in` / `animate-sheet-out`
// in motion.css, reduced motion: no movement); the scrim fades.

/** Root: `open` / `defaultOpen` / `onOpenChange` as Radix. Modal. */
export function Sheet(props: ComponentProps<typeof RadixDialog.Root>) {
  return <RadixDialog.Root {...props} />;
}

/** The element that opens the sheet. Closing returns the focus to it (or to the row). */
export const SheetTrigger = RadixDialog.Trigger;

/** Closes the sheet ("Abbrechen" in the footer). */
export const SheetClose = RadixDialog.Close;

export type SheetPanelProps = Omit<ComponentProps<'div'>, 'title'> & {
  /** The subject, not the page: "Bäckerei Sonnenkorn", "Kontakt bearbeiten". */
  title: string;
  /** Badge(s) next to the title. */
  status?: ReactNode;
  /** One line of context: "Bewegung vom 11.06.2027 · Geschäftskonto". */
  meta?: ReactNode;
  /** Actions at the right, the main action last. */
  footer?: ReactNode;
  /** A secondary action at the left of the footer ("Ignorieren"). */
  footerStart?: ReactNode;
  /** Called by the close button (static use); the real sheet closes itself. */
  onClose?: () => void;
  /** Replaces the close button: the real sheet passes Radix' `Close` here. */
  closeSlot?: ReactNode;
  /** The real sheet passes Radix' Title here to wire `aria-labelledby`. */
  titleAs?: ComponentType<ComponentProps<'h2'>> | 'h2';
};

/** The look of a sheet without the floating logic (the gallery shows it in the flow). */
export function SheetPanel({
  title,
  status,
  meta,
  footer,
  footerStart,
  onClose,
  closeSlot,
  titleAs: TitleTag = 'h2',
  className,
  children,
  ...rest
}: SheetPanelProps) {
  return (
    <div
      {...rest}
      className={cn(
        'relative flex h-full w-sheet max-w-full flex-col border-s-hairline border-line bg-surface-raised text-body text-default shadow-overlay',
        className,
      )}
    >
      <div className="flex flex-none items-start gap-3 border-b-hairline border-line px-6 py-5">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <TitleTag className="m-0 text-section">{title}</TitleTag>
            {status}
          </div>
          {meta ? <span className="text-meta text-muted">{meta}</span> : null}
        </div>
        {closeSlot ?? (
          <IconButton
            variant="quiet"
            size="sm"
            icon={X}
            label={uiText('close')}
            shortcut="Esc"
            onClick={onClose}
            className="-me-2 -mt-0.5"
          />
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 py-5">{children}</div>
      {footer || footerStart ? (
        <div className="flex flex-none flex-wrap items-center justify-end gap-2 border-line border-t-hairline px-6 py-4">
          {footerStart ? <div className="me-auto flex gap-2">{footerStart}</div> : null}
          {footer}
        </div>
      ) : null}
    </div>
  );
}

export type SheetContentProps = Omit<SheetPanelProps, 'onClose' | 'closeSlot' | 'titleAs'>;

/**
 * The sheet: scrim and panel in a portal. First focus goes to the first field when there is one
 * (editing), else to the close button (detail). ⌘↵ / Ctrl↵ triggers the element marked
 * `data-sheet-main` (the "Speichern" button).
 */
export function SheetContent({ onKeyDown, ...panel }: SheetContentProps) {
  const ref = useRef<HTMLDivElement>(null);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    onKeyDown?.(event);
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      const main = ref.current?.querySelector<HTMLElement>('[data-sheet-main]');
      if (main && main.getAttribute('aria-disabled') !== 'true' && !main.hasAttribute('disabled')) {
        event.preventDefault();
        main.click();
      }
    }
  }

  return (
    <RadixDialog.Portal>
      <RadixDialog.Overlay className="fixed inset-0 z-scrim bg-scrim data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
      <RadixDialog.Content
        ref={ref}
        aria-describedby={undefined}
        onKeyDown={handleKeyDown}
        onOpenAutoFocus={(event) => {
          const field = ref.current?.querySelector<HTMLElement>('input, textarea, [role=combobox]');
          if (field) {
            event.preventDefault();
            field.focus();
          }
        }}
        className="fixed inset-y-0 end-0 z-dialog flex max-w-full data-[state=closed]:animate-sheet-out data-[state=open]:animate-sheet-in"
        asChild
      >
        <SheetPanel
          {...panel}
          titleAs={RadixDialog.Title}
          closeSlot={
            <RadixDialog.Close asChild>
              <IconButton
                variant="quiet"
                size="sm"
                icon={X}
                label={uiText('close')}
                shortcut="Esc"
                className="-me-2 -mt-0.5"
              />
            </RadixDialog.Close>
          }
        />
      </RadixDialog.Content>
    </RadixDialog.Portal>
  );
}

export type SheetSectionProps = Omit<ComponentProps<'section'>, 'title'> & {
  /** One or two words: "Vorschlag", "Verlauf". */
  label: string;
  /** One side action at the right of the section head (a link-style Button). */
  action?: ReactNode;
};

/** A block of the sheet's body: a label in capitals and what belongs to it. */
export function SheetSection({ label, action, className, children, ...rest }: SheetSectionProps) {
  const labelId = useId();
  const heading = (
    <h3 id={labelId} className="m-0 text-caps text-hint">
      {label}
    </h3>
  );
  return (
    <section {...rest} aria-labelledby={labelId} className={cn('flex flex-col gap-2.5', className)}>
      {action ? (
        <div className="flex min-w-0 items-baseline justify-between gap-3">
          {heading}
          <span className="flex-none text-meta">{action}</span>
        </div>
      ) : (
        heading
      )}
      {children}
    </section>
  );
}
