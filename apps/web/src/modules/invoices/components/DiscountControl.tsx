// A discount as a share or an amount (INV-07): the kind and the value. Used for the items and for
// the whole invoice. The amounts it leads to are calculated by `@billjack/domain`, not here.
import { Input, MoneyInput, Select } from '../../../ui/index.ts';
import type { DiscountDraft } from '../editor-state.ts';
import { invoiceText } from '../invoices.messages.ts';

type Props = {
  value: DiscountDraft;
  onChange: (value: DiscountDraft) => void;
  /** What the fields are called for assistive technology ("Position 2", "Gesamtrabatt"). */
  name: string;
  /** Items may have no discount; the total discount is removed with its own button. */
  allowNone: boolean;
  error?: string | undefined;
  disabled?: boolean;
};

export function DiscountControl({
  value,
  onChange,
  name,
  allowNone,
  error,
  disabled = false,
}: Props) {
  const kind = value?.kind ?? 'none';
  const errorId = `${name.replace(/\s+/g, '-')}-discount-error`;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          size="sm"
          className="w-field-min"
          disabled={disabled}
          aria-label={`${name}: ${invoiceText('discountKind')}`}
          value={kind}
          options={[
            ...(allowNone ? [{ value: 'none', label: invoiceText('itemDiscountNone') }] : []),
            { value: 'percent', label: invoiceText('discountPercent') },
            { value: 'amount', label: invoiceText('discountAmount') },
          ]}
          onValueChange={(next) => {
            if (next === 'percent') onChange({ kind: 'percent', text: '' });
            else if (next === 'amount') onChange({ kind: 'amount', cents: null });
            else onChange(null);
          }}
        />
        {value?.kind === 'percent' ? (
          <Input
            size="sm"
            className="w-field-min"
            inputMode="decimal"
            addon="%"
            disabled={disabled}
            aria-label={`${name}: ${invoiceText('discountPercentValue')}`}
            aria-describedby={error ? errorId : undefined}
            invalid={error !== undefined}
            value={value.text}
            onChange={(event) => {
              onChange({ kind: 'percent', text: event.target.value });
            }}
          />
        ) : null}
        {value?.kind === 'amount' ? (
          <MoneyInput
            size="sm"
            className="w-field-min"
            disabled={disabled}
            aria-label={`${name}: ${invoiceText('discountAmountValue')}`}
            aria-describedby={error ? errorId : undefined}
            invalid={error !== undefined}
            value={value.cents}
            onValueChange={(cents) => {
              onChange({ kind: 'amount', cents });
            }}
          />
        ) : null}
      </div>
      {error ? (
        <p id={errorId} className="text-meta m-0 text-status-critical">
          {error}
        </p>
      ) : null}
    </div>
  );
}
