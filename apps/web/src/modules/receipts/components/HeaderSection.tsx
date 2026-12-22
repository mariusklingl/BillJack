// The head of the receipt (RCP-02 … RCP-04, R-BEL-09): expense or income, the other side (a
// contact or free text), number, dates – the day of service or a period, never both – and the
// mark "regelmäßig wiederkehrend".
import type { ReceiptCheckFinding } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useApiClient } from '../../../api/index.ts';
import {
  Combobox,
  DateInput,
  FormField,
  Input,
  SegmentedControl,
  Switch,
} from '../../../ui/index.ts';
import { contactSearchOptions } from '../api.ts';
import type { FieldErrors, FormState, ServiceKind } from '../editor-state.ts';
import { receiptText } from '../receipts.messages.ts';
import { noteProps, notesFor } from './notes.tsx';

type Props = {
  form: FormState;
  errors: FieldErrors;
  findings: readonly ReceiptCheckFinding[];
  /** Fields whose text is no date (reported by the date field itself). */
  unreadable: Readonly<Record<string, boolean>>;
  disabled: boolean;
  onChange: (patch: Partial<FormState>) => void;
  onUnreadable: (field: string, unreadable: boolean) => void;
};

const NO_CONTACT = '__none';

export function HeaderSection({
  form,
  errors,
  findings,
  unreadable,
  disabled,
  onChange,
  onUnreadable,
}: Props) {
  const client = useApiClient();
  const [contactText, setContactText] = useState('');
  const contacts = useQuery(contactSearchOptions(client, contactText));
  const found = (contacts.data?.items ?? []).map((contact) => ({
    value: contact.id,
    label: contact.displayName,
    ...(contact.number ? { meta: contact.number } : {}),
  }));
  const contactOptions = [
    { value: NO_CONTACT, label: receiptText('counterpartyContactNone') },
    ...(form.contactId !== null && !found.some((option) => option.value === form.contactId)
      ? [{ value: form.contactId, label: form.counterpartyName || '…' }]
      : []),
    ...found,
  ];

  const dateField = (
    field: 'receiptDate' | 'serviceDate' | 'servicePeriodStart' | 'servicePeriodEnd' | 'dueDate',
    label: string,
    required = false,
  ) => {
    const notes = notesFor(field, errors, findings);
    const bad = unreadable[field] === true;
    return (
      <FormField
        data-field={field}
        label={label}
        required={required}
        disabled={disabled}
        {...noteProps(bad ? { error: receiptText('dateUnreadable') } : notes)}
      >
        <DateInput
          value={form[field]}
          presets={[]}
          onValueChange={(value) => {
            onChange({ [field]: value });
          }}
          onUnreadableChange={(isBad) => {
            onUnreadable(field, isBad);
          }}
        />
      </FormField>
    );
  };

  return (
    <section aria-labelledby="receipt-head" className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="receipt-head" className="text-section m-0">
          {receiptText('sectionReceipt')}
        </h2>
        <SegmentedControl
          aria-label={receiptText('direction')}
          value={form.direction}
          items={[
            { value: 'expense', label: receiptText('directionExpenseOne'), disabled },
            { value: 'income', label: receiptText('directionIncomeOne'), disabled },
          ]}
          onValueChange={(value) => {
            if (value === 'expense' || value === 'income') onChange({ direction: value });
          }}
        />
      </div>

      <FormField
        data-field="counterpartyName"
        label={receiptText('counterparty')}
        required
        disabled={disabled}
        hint={receiptText('counterpartyHint')}
        {...noteProps(notesFor('counterpartyName', errors, findings))}
      >
        <Input
          value={form.counterpartyName}
          maxLength={200}
          onChange={(event) => {
            onChange({ counterpartyName: event.target.value });
          }}
        />
      </FormField>
      <FormField
        data-field="contactId"
        label={receiptText('counterpartyContact')}
        disabled={disabled}
        hint={receiptText('counterpartyContactHint')}
      >
        <Combobox
          placeholder={receiptText('counterpartyContactPlaceholder')}
          options={contactOptions}
          value={form.contactId ?? NO_CONTACT}
          loading={contacts.isFetching}
          onSearch={setContactText}
          onValueChange={(value) => {
            if (value === NO_CONTACT) {
              onChange({ contactId: null });
              return;
            }
            const option = contactOptions.find((candidate) => candidate.value === value);
            onChange({
              contactId: value,
              counterpartyName: option?.label ?? form.counterpartyName,
            });
          }}
        />
      </FormField>

      <div className="grid grid-cols-1 gap-x-4 gap-y-4 narrow:grid-cols-2">
        <FormField
          data-field="number"
          label={receiptText('number')}
          hint={receiptText('numberHint')}
          disabled={disabled}
          {...noteProps(notesFor('number', errors, findings))}
        >
          <Input
            value={form.number}
            maxLength={100}
            onChange={(event) => {
              onChange({ number: event.target.value });
            }}
          />
        </FormField>
        {dateField('receiptDate', receiptText('receiptDate'), true)}
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-caps text-muted">{receiptText('serviceKind')}</span>
          <SegmentedControl
            aria-label={receiptText('serviceKind')}
            value={form.serviceKind}
            items={[
              { value: 'date', label: receiptText('serviceKindDate'), disabled },
              { value: 'period', label: receiptText('serviceKindPeriod'), disabled },
            ]}
            onValueChange={(value) => {
              if (value !== 'date' && value !== 'period') return;
              const kind: ServiceKind = value;
              // Day and period exclude each other (R-BEL-09): the one not chosen is emptied.
              onChange(
                kind === 'date'
                  ? { serviceKind: kind, servicePeriodStart: null, servicePeriodEnd: null }
                  : { serviceKind: kind, serviceDate: null },
              );
            }}
          />
        </div>
        <div className="grid grid-cols-1 gap-x-4 gap-y-4 narrow:grid-cols-2">
          {form.serviceKind === 'date' ? (
            dateField('serviceDate', receiptText('serviceDate'))
          ) : (
            <>
              {dateField('servicePeriodStart', receiptText('servicePeriodStart'))}
              {dateField('servicePeriodEnd', receiptText('servicePeriodEnd'))}
            </>
          )}
          {dateField('dueDate', receiptText('dueDate'))}
        </div>
      </div>

      <Switch
        label={receiptText('recurring')}
        description={receiptText('recurringDescription')}
        disabled={disabled}
        checked={form.isRecurring}
        onCheckedChange={(checked) => {
          onChange({ isRecurring: checked });
        }}
      />
    </section>
  );
}
