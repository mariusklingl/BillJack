// Record a movement by hand (SCR-44): for accounts without an import, mostly the cash box. After
// saving it never changes; a mistake is corrected by a counter entry (R-GOBD-04).
import { CASH_LATE_AFTER_DAYS, type PaymentAccount } from '@billjack/contracts';
import { useState } from 'react';
import { Controller } from 'react-hook-form';
import { z } from 'zod';
import { isApiError } from '../../../api/index.ts';
import {
  apiErrorNotice,
  applyApiError,
  FormBanner,
  useApiForm,
  type ErrorNotice,
} from '../../../forms/index.ts';
import {
  Banner,
  Button,
  DateInput,
  daysBetween,
  FormField,
  formatMoney,
  FormSection,
  Input,
  MoneyInput,
  SegmentedControl,
  Select,
  Sheet,
  SheetClose,
  SheetContent,
  toast,
} from '../../../ui/index.ts';
import { useRecordTransaction } from '../api.ts';
import { bankText } from '../bank.messages.ts';

const FORM_ID = 'record-form';

const recordSchema = z
  .object({
    accountId: z.string().min(1),
    bookingDate: z.string(),
    direction: z.enum(['in', 'out']),
    amountCents: z.number().int().nullable(),
    counterpartyName: z.string().max(160),
    reference: z.string().max(500),
    lateReason: z.string().max(500),
  })
  .superRefine((value, ctx) => {
    if (value.bookingDate === '') {
      ctx.addIssue({ code: 'custom', path: ['bookingDate'], message: bankText('needDate') });
    }
    if (value.amountCents === null) {
      ctx.addIssue({ code: 'custom', path: ['amountCents'], message: bankText('needAmount') });
    } else if (value.amountCents < 1) {
      ctx.addIssue({ code: 'custom', path: ['amountCents'], message: bankText('amountPositive') });
    }
  });
type RecordValues = z.infer<typeof recordSchema>;

const KNOWN_FIELDS = [
  'bookingDate',
  'amountCents',
  'counterpartyName',
  'reference',
  'lateReason',
] as const satisfies readonly (keyof RecordValues)[];

export type RecordSheetProps = {
  /** The accounts to choose from: not archived, not "Privat bezahlt". */
  accounts: readonly PaymentAccount[];
  initialAccountId?: string | null | undefined;
  /** Today as an ISO day, from the clock of the interface. */
  today: string;
  onClose: () => void;
};

export function RecordSheet({ accounts, initialAccountId, today, onClose }: RecordSheetProps) {
  const first = accounts.find((account) => account.id === initialAccountId) ?? accounts[0];
  const form = useApiForm(recordSchema, {
    accountId: first?.id ?? '',
    bookingDate: today,
    direction: 'out',
    amountCents: null,
    counterpartyName: '',
    reference: '',
    lateReason: '',
  } satisfies RecordValues);
  const record = useRecordTransaction();
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const [unreadable, setUnreadable] = useState({ date: false, amount: false });
  const { errors } = form.formState;

  const accountId = form.watch('accountId');
  const direction = form.watch('direction');
  const amount = form.watch('amountCents');
  const account = accounts.find((item) => item.id === accountId);
  const bookingDate = form.watch('bookingDate');
  // R-GOBD-08: a cash box is written up day by day; an entry dated back says why.
  const isLate =
    account?.kind === 'cash' &&
    bookingDate !== '' &&
    !unreadable.date &&
    daysBetween(bookingDate, today) > CASH_LATE_AFTER_DAYS;
  const newBalance =
    account && amount !== null && amount > 0
      ? account.balanceCents + (direction === 'in' ? amount : -amount)
      : null;

  const onValid = async (values: RecordValues) => {
    setNotice(null);
    if (unreadable.date || unreadable.amount || values.amountCents === null) return;
    const lateReason = values.lateReason.trim();
    if (isLate && lateReason === '') {
      form.setError('lateReason', { type: 'custom', message: bankText('needLateReason') });
      return;
    }
    try {
      await record.mutateAsync({
        accountId: values.accountId,
        bookingDate: values.bookingDate,
        direction: values.direction,
        amountCents: values.amountCents,
        counterpartyName: values.counterpartyName.trim() || null,
        reference: values.reference.trim() || null,
        lateReason: isLate ? lateReason : null,
      });
      toast({ tone: 'positive', title: bankText('recorded') });
      onClose();
    } catch (error) {
      if (isApiError(error) && error.code === 'BANK_CASH_BALANCE_NEGATIVE') {
        form.setError('amountCents', { type: 'server', message: bankText('cashNegative') });
        return;
      }
      if (isApiError(error) && error.code === 'BANK_CASH_LATE_REASON_REQUIRED') {
        form.setError('lateReason', { type: 'server', message: bankText('needLateReason') });
        return;
      }
      if (isApiError(error) && error.code === 'BANK_ACCOUNT_ARCHIVED') {
        setNotice({ title: bankText('accountArchived') });
        return;
      }
      setNotice(applyApiError(form, error, KNOWN_FIELDS) ?? apiErrorNotice(error));
    }
  };

  const submitting = form.formState.isSubmitting;
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        title={bankText('recordTitle')}
        meta={bankText('recordMeta')}
        footer={
          <>
            <SheetClose asChild>
              <Button variant="secondary" disabled={submitting}>
                {bankText('cancel')}
              </Button>
            </SheetClose>
            <Button
              variant="primary"
              type="submit"
              form={FORM_ID}
              shortcut="⌘↵"
              loading={submitting}
              data-sheet-main
            >
              {bankText('recordSave')}
            </Button>
          </>
        }
      >
        <form
          id={FORM_ID}
          noValidate
          className="m-0 flex flex-col"
          onSubmit={(event) => {
            void form.handleSubmit(onValid)(event);
          }}
        >
          <FormBanner notice={notice} />
          <FormSection title={bankText('recordTitle')} columns="2">
            <FormField label={bankText('recordAccount')} required className="col-span-full">
              <Controller
                control={form.control}
                name="accountId"
                render={({ field }) => (
                  <Select
                    value={field.value}
                    onValueChange={field.onChange}
                    options={accounts.map((item) => ({ value: item.id, label: item.name }))}
                  />
                )}
              />
            </FormField>
            <FormField label={bankText('recordDate')} required error={errors.bookingDate?.message}>
              <Controller
                control={form.control}
                name="bookingDate"
                render={({ field }) => (
                  <DateInput
                    value={field.value === '' ? null : field.value}
                    onValueChange={(value) => {
                      field.onChange(value ?? '');
                    }}
                    onBlur={field.onBlur}
                    onUnreadableChange={(value) => {
                      setUnreadable((state) => ({ ...state, date: value }));
                    }}
                  />
                )}
              />
            </FormField>
            <FormField label={bankText('recordDirection')} required>
              <Controller
                control={form.control}
                name="direction"
                render={({ field }) => (
                  <SegmentedControl
                    aria-label={bankText('recordDirection')}
                    value={field.value}
                    onValueChange={field.onChange}
                    items={[
                      { value: 'in', label: bankText('directionIn') },
                      { value: 'out', label: bankText('directionOut') },
                    ]}
                  />
                )}
              />
            </FormField>
            <FormField
              label={bankText('recordAmount')}
              required
              error={errors.amountCents?.message}
              hint={
                newBalance === null
                  ? undefined
                  : bankText('recordNewBalance', { balance: formatMoney(newBalance) })
              }
              className="col-span-full"
            >
              <Controller
                control={form.control}
                name="amountCents"
                render={({ field }) => (
                  <MoneyInput
                    value={field.value}
                    onValueChange={field.onChange}
                    onBlur={field.onBlur}
                    onUnreadableChange={(value) => {
                      setUnreadable((state) => ({ ...state, amount: value }));
                    }}
                  />
                )}
              />
            </FormField>
            <FormField
              label={bankText('recordCounterparty')}
              error={errors.counterpartyName?.message}
              className="col-span-full"
            >
              <Input {...form.register('counterpartyName')} maxLength={160} />
            </FormField>
            <FormField
              label={bankText('recordReference')}
              error={errors.reference?.message}
              className="col-span-full"
            >
              <Input {...form.register('reference')} maxLength={500} />
            </FormField>
            {isLate ? (
              <FormField
                label={bankText('recordLateReason')}
                required
                hint={bankText('recordLateReasonHint', { days: CASH_LATE_AFTER_DAYS })}
                error={errors.lateReason?.message}
                className="col-span-full"
              >
                <Input {...form.register('lateReason')} maxLength={500} />
              </FormField>
            ) : null}
          </FormSection>
          <Banner variant="inline" tone="locked" title={bankText('recordFinal')} />
        </form>
      </SheetContent>
    </Sheet>
  );
}
