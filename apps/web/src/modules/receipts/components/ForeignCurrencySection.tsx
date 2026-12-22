// A receipt in another currency (RCP-07, R-BEL-05): what is printed on it – amount and currency.
// What is booked is the euro amount of the payment; this only keeps the original.
import { Button, Disclosure, FormField, Input, MoneyInput } from '../../../ui/index.ts';
import { normalizeCurrency, type FieldErrors, type FormState } from '../editor-state.ts';
import { receiptText } from '../receipts.messages.ts';
import { noteProps, notesFor } from './notes.tsx';

type Props = {
  form: FormState;
  errors: FieldErrors;
  disabled: boolean;
  onChange: (patch: Partial<FormState>) => void;
  onUnreadable: (field: string, unreadable: boolean) => void;
};

export function ForeignCurrencySection({ form, errors, disabled, onChange, onUnreadable }: Props) {
  const filled = form.foreignCurrency !== '' || form.foreignAmountCents !== null;
  const failing =
    errors['original.currency'] !== undefined || errors['original.amountCents'] !== undefined;
  const code = normalizeCurrency(form.foreignCurrency);
  return (
    <Disclosure
      title={receiptText('foreignTitle')}
      {...(filled || failing ? { defaultOpen: true } : {})}
    >
      <div className="flex flex-col gap-4 pb-3">
        <p className="text-meta m-0 text-muted">{receiptText('foreignHint')}</p>
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <FormField
            data-field="original.currency"
            label={receiptText('foreignCurrency')}
            disabled={disabled}
            {...noteProps(notesFor('original.currency', errors, []))}
          >
            <Input
              maxLength={3}
              placeholder="USD"
              value={form.foreignCurrency}
              onChange={(event) => {
                onChange({ foreignCurrency: event.target.value.toUpperCase() });
              }}
            />
          </FormField>
          <FormField
            data-field="original.amountCents"
            label={receiptText('foreignAmount')}
            disabled={disabled}
            {...noteProps(notesFor('original.amountCents', errors, []))}
          >
            <MoneyInput
              {...(/^[A-Z]{3}$/.test(code) ? { currency: code } : {})}
              value={form.foreignAmountCents}
              onValueChange={(cents) => {
                onChange({ foreignAmountCents: cents });
              }}
              onUnreadableChange={(bad) => {
                onUnreadable('original.amountCents', bad);
              }}
            />
          </FormField>
        </div>
        {disabled || !filled ? null : (
          <div>
            <Button
              variant="quiet"
              size="sm"
              onClick={() => {
                onChange({ foreignCurrency: '', foreignAmountCents: null });
              }}
            >
              {receiptText('foreignRemove')}
            </Button>
          </div>
        )}
      </div>
    </Disclosure>
  );
}
