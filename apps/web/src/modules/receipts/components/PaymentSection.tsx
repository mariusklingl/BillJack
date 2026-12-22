// "Wie bezahlt?" (RCP-08, R-BEL-06, R-BEL-07): by bank (the payment is allocated later), in cash
// or out of private money. Cash and private need the day of payment; a bank line carries its own,
// so the date disappears and is emptied (the check refuses a date there).
import type { ReceiptCheckFinding, ReceiptPaymentMethod } from '@billjack/contracts';
import { DateInput, FormField, SegmentedControl } from '../../../ui/index.ts';
import type { FieldErrors, FormState } from '../editor-state.ts';
import { receiptText } from '../receipts.messages.ts';
import { noteProps, notesFor } from './notes.tsx';

const HINT = {
  bank: 'paymentBankHint',
  cash: 'paymentCashHint',
  private: 'paymentPrivateHint',
} as const satisfies Record<ReceiptPaymentMethod, string>;

type Props = {
  form: FormState;
  errors: FieldErrors;
  findings: readonly ReceiptCheckFinding[];
  unreadable: Readonly<Record<string, boolean>>;
  disabled: boolean;
  onChange: (patch: Partial<FormState>) => void;
  onUnreadable: (field: string, unreadable: boolean) => void;
};

export function PaymentSection({
  form,
  errors,
  findings,
  unreadable,
  disabled,
  onChange,
  onUnreadable,
}: Props) {
  const dated = form.paymentMethod !== 'bank';
  return (
    <section aria-labelledby="receipt-payment" className="flex flex-col gap-4">
      <h2 id="receipt-payment" className="text-section m-0">
        {receiptText('sectionPayment')}
      </h2>
      <div data-field="paymentMethod">
        <SegmentedControl
          aria-label={receiptText('paymentMethod')}
          value={form.paymentMethod}
          items={[
            { value: 'bank', label: receiptText('paymentBank'), disabled },
            { value: 'cash', label: receiptText('paymentCash'), disabled },
            { value: 'private', label: receiptText('paymentPrivate'), disabled },
          ]}
          onValueChange={(value) => {
            if (value !== 'bank' && value !== 'cash' && value !== 'private') return;
            // The bank line carries the day of payment itself: nothing stays behind.
            onChange(
              value === 'bank' ? { paymentMethod: value, paidOn: null } : { paymentMethod: value },
            );
            if (value === 'bank') onUnreadable('paidOn', false);
          }}
        />
      </div>
      <p className="text-meta m-0 text-muted">{receiptText(HINT[form.paymentMethod])}</p>
      {dated ? (
        <FormField
          data-field="paidOn"
          label={receiptText('paidOn')}
          required
          disabled={disabled}
          {...noteProps(
            unreadable['paidOn'] === true
              ? { error: receiptText('dateUnreadable') }
              : notesFor('paidOn', errors, findings),
          )}
        >
          <DateInput
            value={form.paidOn}
            presets={[]}
            onValueChange={(value) => {
              onChange({ paidOn: value });
            }}
            onUnreadableChange={(bad) => {
              onUnreadable('paidOn', bad);
            }}
          />
        </FormField>
      ) : null}
    </section>
  );
}
