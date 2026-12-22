// Invoice date, service date or period, payment term, reference, the number preview
// (INV-04, INV-05, R-RE-06) and the GiroCode switch (R-PAY-01).
import { dueDate } from '@billjack/domain';
import {
  DateInput,
  FormField,
  Input,
  SegmentedControl,
  Switch,
  formatDate,
} from '../../../ui/index.ts';
import type { FieldErrors, FormState, ServiceKind } from '../editor-state.ts';
import { invoiceText } from '../invoices.messages.ts';

type Props = {
  form: FormState;
  errors: FieldErrors;
  /** Fields whose text is no date (reported by the date field itself). */
  unreadable: Readonly<Record<string, boolean>>;
  numberPreview: string;
  disabled: boolean;
  onChange: (patch: Partial<FormState>) => void;
  onUnreadable: (field: string, unreadable: boolean) => void;
};

export function DataSection({
  form,
  errors,
  unreadable,
  numberPreview,
  disabled,
  onChange,
  onUnreadable,
}: Props) {
  const termDays = /^\d{1,3}$/.test(form.paymentTerm.trim()) ? Number(form.paymentTerm) : null;
  const due = dueDate(form.invoiceDate, termDays);
  const dateError = (field: string) =>
    unreadable[field] === true ? invoiceText('dateUnreadable') : undefined;
  const date = (
    field: 'invoiceDate' | 'serviceDate' | 'servicePeriodStart' | 'servicePeriodEnd',
    label: string,
  ) => (
    <FormField data-field={field} label={label} disabled={disabled} error={dateError(field)}>
      <DateInput
        value={form[field]}
        presets={[]}
        onValueChange={(value) => {
          onChange({ [field]: value });
        }}
        onUnreadableChange={(bad) => {
          onUnreadable(field, bad);
        }}
      />
    </FormField>
  );

  return (
    <section aria-labelledby="invoice-data" className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="invoice-data" className="text-section m-0">
          {invoiceText('sectionData')}
        </h2>
        <SegmentedControl
          aria-label={invoiceText('serviceKind')}
          value={form.serviceKind}
          items={[
            { value: 'date', label: invoiceText('serviceKindDate'), disabled },
            { value: 'period', label: invoiceText('serviceKindPeriod'), disabled },
          ]}
          onValueChange={(value) => {
            if (value === 'date' || value === 'period') {
              const kind: ServiceKind = value;
              onChange({ serviceKind: kind });
            }
          }}
        />
      </div>

      <div className="grid grid-cols-1 gap-x-4 gap-y-4 narrow:grid-cols-2">
        {date('invoiceDate', invoiceText('fieldDate'))}
        <FormField
          label={invoiceText('fieldNumber')}
          hint={invoiceText('numberHint', { number: numberPreview })}
        >
          <Input disabled readOnly value={invoiceText('numberValue')} />
        </FormField>
        {form.serviceKind === 'date' ? (
          date('serviceDate', invoiceText('fieldServiceDate'))
        ) : (
          <>
            {date('servicePeriodStart', invoiceText('fieldServiceStart'))}
            {date('servicePeriodEnd', invoiceText('fieldServiceEnd'))}
          </>
        )}
        <FormField
          data-field="paymentTermDays"
          label={invoiceText('fieldTerm')}
          disabled={disabled}
          error={errors['paymentTermDays']}
          hint={
            due ? invoiceText('termHint', { date: formatDate(due) }) : invoiceText('termHintNone')
          }
        >
          <Input
            inputMode="numeric"
            addon={invoiceText('termAddon')}
            value={form.paymentTerm}
            onChange={(event) => {
              onChange({ paymentTerm: event.target.value });
            }}
          />
        </FormField>
        <FormField
          data-field="reference"
          label={invoiceText('fieldReference')}
          hint={invoiceText('referenceHint')}
          disabled={disabled}
        >
          <Input
            value={form.reference}
            onChange={(event) => {
              onChange({ reference: event.target.value });
            }}
          />
        </FormField>
      </div>
      {form.paymentCode === undefined ? null : (
        <Switch
          layout="between"
          label={invoiceText('fieldPaymentCode')}
          description={invoiceText('paymentCodeHint')}
          checked={form.paymentCode}
          disabled={disabled}
          onCheckedChange={(checked) => {
            onChange({ paymentCode: checked });
          }}
        />
      )}
    </section>
  );
}
