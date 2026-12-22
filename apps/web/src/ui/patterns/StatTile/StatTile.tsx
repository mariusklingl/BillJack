import { cva } from 'class-variance-authority';
import { ArrowRight, ArrowUp, ArrowDown, Minus } from 'lucide-react';
import { createContext, useContext, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Icon } from '../../primitives/Icon/index.ts';
import { Skeleton } from '../../primitives/Skeleton/index.ts';
import { statText } from './StatTile.messages.ts';

// A key figure: label, value, and what it relates to. Facts first, no decoration.
// Measures: components/StatTile/styles.css – gap space-1; label text-caps hint; marker
// space-2.5 square, radius-badge, gap space-2; value text-figure-sm (lg: text-figure) semibold
// tracking-tight; "of" text-body muted; sub and comparison text-meta muted, icon size-icon-sm.
// Row: gap space-6 × space-8, below space-6 + hairline; divided: padding space-8 + vertical line.

const RowContext = createContext<{ loading: boolean; variant: 'lead' | 'divided' }>({
  loading: false,
  variant: 'lead',
});

export type StatTileProps = Omit<ComponentProps<'div'>, 'children' | 'title'> & {
  /** One or two words. */
  label: string;
  /** Finished text ("10.164,60 €", "8", "nach 3 Tagen"); amounts through `formatMoney` or `<Amount>`. */
  value: ReactNode;
  size?: 'md' | 'lg';
  /** What the value relates to, behind it: "von 25.000,00 €". */
  of?: string;
  /** Extra line: origin, period, count. */
  sub?: ReactNode;
  /** Symbol + word, no signal colour. */
  comparison?: { direction: 'up' | 'down' | 'flat'; text: string };
  /** Colour mark of the chart series. */
  marker?: 'income' | 'expense';
  /** The whole tile is a link (to the filtered list). */
  href?: string;
};

const MARKER = { income: 'bg-chart-income', expense: 'bg-chart-expense' } as const;
const DIRECTION = { up: ArrowUp, down: ArrowDown, flat: Minus } as const;

const tile = cva('group/tile flex min-w-0 flex-col gap-1', {
  variants: { link: { true: 'no-underline text-default', false: '' } },
});

export function StatTile({
  label,
  value,
  size = 'md',
  of,
  sub,
  comparison,
  marker,
  href,
  className,
  ...rest
}: StatTileProps) {
  const { loading } = useContext(RowContext);
  if (loading) {
    return (
      <div {...rest} className={cn('min-w-0 flex-1', className)}>
        <Skeleton shape="tile" />
      </div>
    );
  }
  const body = (
    <>
      <span className="text-caps flex items-center gap-2 text-hint group-hover/tile:text-accent-text">
        {marker ? (
          <span
            aria-hidden="true"
            className={cn('size-2.5 flex-none rounded-badge', MARKER[marker])}
          />
        ) : null}
        {label}
        {href ? (
          <Icon
            icon={ArrowRight}
            size="sm"
            className="ms-auto transition-transform duration-hover group-hover/tile:translate-x-0.5 group-hover/tile:text-accent-text"
          />
        ) : null}
      </span>
      <span
        className={cn(
          'flex flex-wrap items-baseline gap-x-1 font-semibold tracking-tight tabular-nums',
          size === 'lg' ? 'text-figure' : 'text-figure-sm',
          href && 'group-hover/tile:underline',
        )}
      >
        {value}
        {of ? (
          <span className="text-body font-regular tracking-normal text-muted">{of}</span>
        ) : null}
      </span>
      {sub ? <span className="text-meta text-muted">{sub}</span> : null}
      {comparison ? (
        <span className="flex items-center gap-1 text-meta text-muted">
          <Icon icon={DIRECTION[comparison.direction]} size="sm" />
          <span className="sr-only">{statText(comparison.direction)}: </span>
          {comparison.text}
        </span>
      ) : null}
    </>
  );
  const classes = cn(tile({ link: Boolean(href) }), 'min-w-0 flex-1', className);
  return href ? (
    <a
      {...(rest as ComponentProps<'a'>)}
      href={href}
      className={cn(classes, 'rounded-control outline-offset-4')}
    >
      {body}
    </a>
  ) : (
    <div {...rest} className={classes}>
      {body}
    </div>
  );
}

export type StatTileRowProps = Omit<ComponentProps<'div'>, 'children'> & {
  /** `lead`: the first tile is large, hairline instead of cards. `divided`: equal tiles with lines. */
  variant?: 'lead' | 'divided';
  /** The figures of a row load together. */
  loading?: boolean;
  children: ReactNode;
};

export function StatTileRow({
  variant = 'lead',
  loading = false,
  className,
  children,
  ...rest
}: StatTileRowProps) {
  return (
    <RowContext value={{ loading, variant }}>
      <div
        role="group"
        aria-busy={loading || undefined}
        {...rest}
        className={cn(
          'flex gap-x-8 gap-y-6 max-narrow:flex-col',
          variant === 'lead'
            ? 'border-b-hairline border-line pb-6'
            : 'gap-x-0 [&>*]:px-8 [&>*:first-child]:ps-0 [&>*:not(:first-child)]:border-s-hairline [&>*:not(:first-child)]:border-line',
          className,
        )}
      >
        {children}
        {loading ? (
          <span role="status" className="sr-only">
            {statText('loading')}
          </span>
        ) : null}
      </div>
    </RowContext>
  );
}
