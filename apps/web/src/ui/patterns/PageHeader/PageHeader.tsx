import { Check, ChevronRight, CircleAlert, Eye, Info, LoaderCircle, Lock } from 'lucide-react';
import { Slot } from 'radix-ui';
import { cloneElement, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Button } from '../../primitives/Button/index.ts';
import { Icon, type IconComponent } from '../../primitives/Icon/index.ts';
import { pageHeaderText } from './PageHeader.messages.ts';

// The design's PageHeader has twelve props. Here the header is a frame with four slots (`context`,
// `status`, `aside`, `toolbar`) plus small parts that fill them: PageHeaderCrumbs, PageHeaderSaveState,
// PageHeaderStats, PageHeaderAside, PageHeaderNote. Nothing here knows an invoice or a role.

export type PageHeaderProps = Omit<ComponentProps<'header'>, 'title'> & {
  /** `workbench`: no main action in the head; progress on the right, a keyboard bar below. */
  variant?: 'default' | 'workbench';
  /** Above the title: `PageHeaderCrumbs` or `PageHeaderEyebrow` (the date on an overview). */
  context?: ReactNode;
  /** The page title (h1): a noun or a document number. */
  title: string;
  /** Next to the title: Badges and a `PageHeaderSaveState`. */
  status?: ReactNode;
  /** Under the title (`workbench`: next to it): text or `PageHeaderStats`. */
  subtitle?: ReactNode;
  /** Right edge: `PageHeaderAside` (actions + note) or, in `workbench`, a progress bar. */
  aside?: ReactNode;
  /** Only `workbench`: the keyboard bar under the head. */
  toolbar?: ReactNode;
  /** A role note (`PageHeaderNote tone="role"`): its own line under the head, full width. */
  note?: ReactNode;
};

/** The head of every page: where am I, in which state, what can I do now (top right). */
export function PageHeader({
  variant = 'default',
  context,
  title,
  status,
  subtitle,
  aside,
  toolbar,
  note,
  className,
  ...rest
}: PageHeaderProps) {
  const workbench = variant === 'workbench';
  return (
    <header
      {...rest}
      className={cn(
        'flex flex-col gap-4 border-b-hairline border-line pb-5 text-default',
        workbench && 'pb-4.5',
        className,
      )}
    >
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          {context}
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
            <h1 className="text-title m-0 tracking-tight">{title}</h1>
            {status}
            {workbench ? subtitle : null}
          </div>
          {workbench ? null : subtitle}
        </div>
        {aside}
      </div>
      {workbench ? toolbar : null}
      {note}
    </header>
  );
}

type CrumbBase = {
  label: string;
  /** Further attributes of the link (a click handler for a router, `data-force` in the gallery). */
  linkProps?: Omit<ComponentProps<'a'>, 'href' | 'children'> & { 'data-force'?: string };
};

export type Crumb =
  | (CrumbBase & {
      href?: string;
      asChild?: false;
    })
  | (CrumbBase & {
      /** The link is the element in `children` (a router `Link`); the label becomes its text. */
      asChild: true;
      children: ReactElement<{ children?: ReactNode }>;
    });

const crumbLinkClass =
  'rounded-badge text-muted no-underline hover:text-default hover:underline hover:decoration-1 hover:underline-offset-2';

function CrumbLink({ item }: { item: Crumb }) {
  if (item.asChild) {
    return (
      <Slot.Root {...item.linkProps} className={crumbLinkClass}>
        {cloneElement(item.children, undefined, item.label)}
      </Slot.Root>
    );
  }
  return (
    <a {...item.linkProps} href={item.href} className={crumbLinkClass}>
      {item.label}
    </a>
  );
}

export type PageHeaderCrumbsProps = Omit<ComponentProps<'nav'>, 'children'> & {
  /** The last entry is the current page and has no link. */
  items: readonly Crumb[];
};

/** The path to this page: `Rechnungen › Neu`. */
export function PageHeaderCrumbs({ items, className, ...rest }: PageHeaderCrumbsProps) {
  return (
    <nav aria-label={pageHeaderText('path')} {...rest} className={className}>
      <ol className="text-body m-0 flex list-none flex-wrap items-center gap-1.5 p-0 text-muted">
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <li
              key={`${item.label}-${String(index)}`}
              className="inline-flex items-center gap-1.5"
              {...(last ? { 'aria-current': 'page' as const } : {})}
            >
              {!last && (item.asChild || item.href) ? <CrumbLink item={item} /> : item.label}
              {last ? null : <Icon icon={ChevronRight} size="sm" className="text-hint" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** A line of context over the title when there is no path ("Montag, 14. Juni 2027"). */
export function PageHeaderEyebrow({ className, ...rest }: ComponentProps<'span'>) {
  return <span {...rest} className={cn('text-body text-muted', className)} />;
}

export type PageHeaderStatsProps = Omit<ComponentProps<'div'>, 'children'> & {
  /** `value` is what the caller formatted (an Amount); the header does not calculate. */
  items: readonly { label: string; value: ReactNode }[];
};

/** Key figures under the title: `Offen 2.230,08 €`. */
export function PageHeaderStats({ items, className, ...rest }: PageHeaderStatsProps) {
  return (
    <div
      {...rest}
      className={cn(
        'text-body flex flex-wrap items-baseline gap-x-6 gap-y-1 text-muted',
        className,
      )}
    >
      {items.map((item) => (
        <span key={item.label} className="inline-flex items-baseline gap-1.5">
          {item.label} <span className="text-default">{item.value}</span>
        </span>
      ))}
    </div>
  );
}

export type PageHeaderSaveStateProps = Omit<ComponentProps<'span'>, 'children'> & {
  state: 'saved' | 'saving' | 'error';
  /** Replaces the default text ("Entwurf gespeichert · vor 4 Sek."). */
  children?: ReactNode;
  /** `error` only: shows the link "Erneut versuchen". */
  onRetry?: () => void;
};

const SAVE_ICON: Record<PageHeaderSaveStateProps['state'], IconComponent> = {
  saved: Check,
  saving: LoaderCircle,
  error: CircleAlert,
};

/** Autosave status next to the title; announced politely (`role="status"`). */
export function PageHeaderSaveState({
  state,
  children,
  onRetry,
  className,
  ...rest
}: PageHeaderSaveStateProps) {
  return (
    <span className="inline-flex items-center gap-2">
      <span
        role="status"
        {...rest}
        className={cn(
          'text-meta inline-flex items-center gap-1.5',
          state === 'error' ? 'text-status-critical' : 'text-muted',
          className,
        )}
      >
        <Icon
          icon={SAVE_ICON[state]}
          size="sm"
          className={cn(
            state === 'saved' && 'text-status-positive',
            state === 'saving' && 'animate-spinner text-hint',
            state === 'error' && 'text-status-critical',
          )}
        />
        {children ?? pageHeaderText(state)}
      </span>
      {state === 'error' && onRetry ? (
        <Button variant="link" size="sm" onClick={onRetry}>
          {pageHeaderText('retry')}
        </Button>
      ) : null}
    </span>
  );
}

export type PageHeaderAsideProps = Omit<ComponentProps<'div'>, 'children'> & {
  /** Side actions (secondary) and **one** main action (primary), in this order. */
  actions: ReactNode;
  /** A `PageHeaderNote` under the actions: the consequence or the reason for a locked action. */
  note?: ReactNode;
};

/** Right edge of a default head: actions, optionally a note below. */
export function PageHeaderAside({ actions, note, className, ...rest }: PageHeaderAsideProps) {
  return (
    <div
      {...rest}
      className={cn('flex flex-col items-end gap-2.5', note && 'self-start', className)}
    >
      <div className="flex flex-wrap justify-end gap-2">{actions}</div>
      {note}
    </div>
  );
}

export type PageHeaderNoteProps = Omit<ComponentProps<'p'>, 'children'> & {
  /**
   * `info`: consequence of the main action · `reason`: why the main action is locked (give `id`
   * and point the button's `aria-describedby` at it) · `role`: role note, a full-width line.
   */
  tone?: 'info' | 'reason' | 'role';
  /** Another symbol: the role note shows an eye for "Lesen", a lock for "Mitarbeit". */
  icon?: IconComponent;
  children: ReactNode;
};

const NOTE_ICON = { info: Info, reason: Lock, role: Eye } as const;

/** One sentence about the head. Put the role or the key words in `<strong>`. */
export function PageHeaderNote({
  tone = 'info',
  icon,
  className,
  children,
  ...rest
}: PageHeaderNoteProps) {
  const role = tone === 'role';
  return (
    <p
      {...rest}
      className={cn(
        'text-meta m-0 flex items-start gap-2 text-muted [&_strong]:font-semibold [&_strong]:text-default',
        role ? 'items-center' : 'max-w-column-secondary-min',
        className,
      )}
    >
      <Icon
        icon={icon ?? NOTE_ICON[tone]}
        size="sm"
        className={cn('flex-none', role ? 'mt-0' : 'mt-0.5')}
      />
      <span>{children}</span>
    </p>
  );
}
