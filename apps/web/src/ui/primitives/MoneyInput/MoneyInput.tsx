import { Lock } from 'lucide-react';
import { useState, type ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';
import { fieldAddon, fieldControl, fieldFrame, fieldIcon } from '../../lib/field.ts';
import { filterAmountInput, formatAmount, readAmount } from '../../format/amount.ts';
import { mergeRefs } from '../../lib/refs.ts';
import { useFormFieldControl } from '../FormField/field-context.ts';
import { Icon } from '../Icon/index.ts';

export type MoneyInputProps = Omit<
  ComponentProps<'input'>,
  'value' | 'defaultValue' | 'onChange' | 'size' | 'type' | 'inputMode' | 'children'
> & {
  /** The amount in **cents** (an integer), `null` when empty. */
  value?: number | null;
  onValueChange?: (cents: number | null) => void;
  /** ISO code; the addon shows "€" for EUR and the code otherwise. */
  currency?: string;
  /** Allows "−" (correction, counter booking). */
  allowNegative?: boolean;
  /** `strong` for a total. */
  emphasis?: 'normal' | 'strong';
  size?: 'md' | 'sm';
  invalid?: boolean;
  warning?: boolean;
  /** Called when the text left in the field cannot be read as an amount (and again when it can). */
  onUnreadableChange?: (unreadable: boolean) => void;
  /** Frame class (width, placement). */
  className?: string;
};

/**
 * An amount field: right-aligned tabular digits, German format "1.234,56", the value behind it is
 * always an integer in cents (R-GELD-01, never a float). While typing the raw text stays; on leaving
 * (blur, ↵, Tab) it is formatted; Esc restores the value from before the edit.
 */
export function MoneyInput({
  value = null,
  onValueChange,
  currency = 'EUR',
  allowNegative = false,
  emphasis = 'normal',
  size,
  invalid,
  warning,
  onUnreadableChange,
  className,
  placeholder = '0,00',
  ref,
  ...rest
}: MoneyInputProps) {
  const field = useFormFieldControl({ ...rest, invalid, warning, size });
  const [draft, setDraft] = useState<string | null>(null); // the raw text while editing
  const [unreadable, setUnreadable] = useState(false);
  const readOnly = rest.readOnly === true;
  const text = draft ?? (value === null ? '' : formatAmount(value));

  function setUnreadableState(next: boolean) {
    if (next !== unreadable) {
      setUnreadable(next);
      onUnreadableChange?.(next);
    }
  }

  function commit() {
    if (draft === null) return;
    const cents = readAmount(draft, allowNegative);
    if (cents === undefined) {
      // Stay in the draft: the user sees what they typed, marked invalid.
      setUnreadableState(true);
      return;
    }
    setUnreadableState(false);
    setDraft(null);
    if (cents !== value) onValueChange?.(cents);
  }

  const invalidNow = field.invalid || unreadable;
  const state = field.disabled
    ? 'disabled'
    : invalidNow
      ? 'error'
      : field.warning
        ? 'warning'
        : readOnly
          ? 'readonly'
          : 'default';

  return (
    <div className={cn(fieldFrame({ size: field.size, state }), className)}>
      {readOnly ? <Icon icon={Lock} className={fieldIcon} /> : null}
      <input
        {...rest}
        ref={mergeRefs(ref)}
        id={field.id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={text}
        placeholder={placeholder}
        aria-describedby={field.describedBy}
        aria-invalid={invalidNow ? true : undefined}
        required={field.required}
        disabled={field.disabled}
        className={cn(
          fieldControl,
          'text-end placeholder:text-hint',
          emphasis === 'strong' && 'font-semibold',
        )}
        onFocus={(event) => {
          rest.onFocus?.(event);
        }}
        onChange={(event) => {
          if (readOnly) return;
          const next = filterAmountInput(event.target.value, allowNegative);
          setDraft(next);
          if (unreadable && readAmount(next, allowNegative) !== undefined)
            setUnreadableState(false);
        }}
        onBlur={(event) => {
          rest.onBlur?.(event);
          commit();
        }}
        onKeyDown={(event) => {
          rest.onKeyDown?.(event);
          if (event.key === 'Enter') commit();
          else if (event.key === 'Escape' && draft !== null) {
            event.preventDefault();
            setDraft(null);
            setUnreadableState(false);
          }
        }}
      />
      <span
        className={cn(fieldAddon, 'ms-0 min-w-3 justify-end', field.disabled && 'text-disabled')}
      >
        {currency === 'EUR' ? '€' : currency}
      </span>
    </div>
  );
}
