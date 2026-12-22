import { cva, type VariantProps } from 'class-variance-authority';
import { ArrowRight } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';
import { formatMoney } from '../../format/format.ts';
import { formatMoneySigned, type MoneySign } from '../../format/money-sign.ts';
import { Icon } from '../Icon/index.ts';
import { amountText } from './Amount.messages.ts';

// Measures: components/Amount/styles.css – text-body 14/20 (strong 16/22, title 28/36, figure
// 40/48), semibold, gap space-1, tabular digits (set globally), never red: the sign carries the
// direction. Alignment in a table is the cell's job, not Amount's.
const amountVariants = cva('inline-flex items-baseline gap-1 whitespace-nowrap text-default', {
  variants: {
    size: {
      table: 'text-body',
      strong: 'text-strong',
      title: 'text-title',
      figure: 'text-figure',
    },
    weight: {
      semibold: 'font-semibold',
      regular: 'font-regular',
      // The total under the double line.
      total: 'font-bold',
    },
    variant: {
      inline: '',
      // The addition (foreign currency, rest) in its own line under the amount, right-aligned.
      stacked: 'flex-col items-end gap-0',
      // Cancelled: struck through and quiet; it no longer counts.
      void: 'text-hint line-through decoration-1',
    },
  },
  defaultVariants: { size: 'table', weight: 'semibold', variant: 'inline' },
});

export type AmountOriginal = {
  /** Cents of the original currency. */
  value: number;
  /** ISO code, shown as written (`USD`). */
  currency: string;
};

export type AmountProps = Omit<ComponentProps<'span'>, 'children'> &
  VariantProps<typeof amountVariants> & {
    /** Money as an integer in cents – never a float. */
    value: number;
    /** ISO code; `EUR` is drawn as `€`. */
    currency?: string;
    /** `auto`: only a minus. `always`: bank movements (`+39,99 €`). `none`: absolute value. */
    sign?: MoneySign;
    /** Total in cents: shows "Rest von Gesamt" (`0,09 € von 39,99 €`). */
    of?: number;
    /** Amount in a foreign currency that was converted to `value` (`11,90 USD → 10,40 €`). */
    original?: AmountOriginal;
  };

/** A sum of money in the one way BillJack shows money. See components/Amount/README.md. */
export function Amount({
  value,
  currency = 'EUR',
  sign = 'auto',
  size,
  weight,
  variant,
  of,
  original,
  className,
  ...rest
}: AmountProps) {
  const stacked = variant === 'stacked';
  const addition = cn('text-muted font-regular', stacked && 'text-meta');
  const foreign =
    original === undefined ? null : (
      <span className={addition}>{formatMoney(original.value, original.currency)}</span>
    );
  return (
    <span {...rest} className={cn(amountVariants({ size, weight, variant }), className)}>
      {variant === 'void' ? <span className="sr-only">{amountText('voided')} </span> : null}
      {stacked ? null : foreign}
      {original !== undefined && !stacked ? (
        <Icon
          icon={ArrowRight}
          size="sm"
          label={amountText('converted')}
          className="self-center text-hint"
        />
      ) : null}
      <span>{formatMoneySigned(value, currency, sign)}</span>
      {stacked ? foreign : null}
      {of === undefined ? null : (
        <span className={addition}>
          {amountText('of')} {formatMoney(of, currency)}
        </span>
      )}
    </span>
  );
}
