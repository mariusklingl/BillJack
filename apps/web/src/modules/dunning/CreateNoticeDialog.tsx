// "Schreiben erstellen": level, deadline, the fee and interest the person enters (R-MAHN-01, never
// calculated) and the text with placeholders. Creating stores the letter with its PDF; sending is
// the next step in the send dialog, after a look at the mail – nothing goes out by itself.
import {
  DEFAULT_DUNNING_DEADLINE_DAYS,
  LATE_PAYMENT_FLAT_FEE_CENTS,
  dunningPlaceholderUnknownErrorDetailsSchema,
  type DunningLevel,
  type DunningNotice,
} from '@billjack/contracts';
import { addDays } from '@billjack/domain';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { isApiError, useApiClient } from '../../api/index.ts';
import {
  Button,
  DateInput,
  Dialog,
  DialogContent,
  DialogFooter,
  FormField,
  Input,
  MoneyInput,
  Select,
  formatMoney,
  toast,
} from '../../ui/index.ts';
import { today } from './dates.ts';
import { customerIsBusinessOptions, dunningSettingsOptions, useCreateNotice } from './api.ts';
import { dunningText } from './dunning.messages.ts';

const FORM_ID = 'dunning-create';

export type CreateNoticeTarget = {
  readonly invoiceId: string;
  readonly number: string;
  readonly openCents: number;
  /** The customer; whether it is a business decides on the flat fee (R-MAHN-01). */
  readonly contactId: string | null;
  /** The level to start with (the suggestion of the worklist), else the first. */
  readonly level: number | null;
};

export type CreateNoticeDialogProps = {
  readonly target: CreateNoticeTarget | null;
  readonly onOpenChange: (open: boolean) => void;
  /** The letter is stored; the caller opens the send dialog. */
  readonly onCreated: (notice: DunningNotice) => void;
};

type Form = {
  level: number;
  paymentDeadline: string | null;
  feeCents: number | null;
  interestCents: number | null;
  letterText: string;
};

const formOf = (level: DunningLevel): Form => ({
  level: level.level,
  paymentDeadline: addDays(today(), DEFAULT_DUNNING_DEADLINE_DAYS),
  feeCents: level.feeCents,
  interestCents: null,
  letterText: level.letterText,
});

function errorText(error: unknown): string {
  if (!isApiError(error)) return dunningText('createFailed');
  switch (error.code) {
    case 'DUNNING_NOT_DUNNABLE':
      return dunningText('notDunnable');
    case 'DUNNING_DEADLINE_INVALID':
      return dunningText('deadlineInvalid');
    case 'DUNNING_LEVEL_UNKNOWN':
      return dunningText('levelUnknown');
    case 'COMPANY_INCOMPLETE':
      return dunningText('companyIncomplete');
    case 'DUNNING_PLACEHOLDER_UNKNOWN': {
      const details = dunningPlaceholderUnknownErrorDetailsSchema.safeParse(error.details);
      return details.success
        ? dunningText('placeholderUnknown', { names: details.data.unknown.join(', ') })
        : dunningText('createFailed');
    }
    default:
      return dunningText('createFailed');
  }
}

/**
 * R-MAHN-01 (§ 288 Abs. 5 BGB): a business customer may be charged the flat fee of 40 € – offered
 * as a button, filled in only on a click. For a customer who is no business a short note says why
 * it is not offered. Unknown customer: neither.
 */
function FlatFee({
  contactId,
  onUse,
}: {
  contactId: string | null;
  onUse: (cents: number) => void;
}) {
  const client = useApiClient();
  const isBusiness = useQuery({
    ...customerIsBusinessOptions(client, contactId ?? ''),
    enabled: contactId !== null,
  });
  const amount = formatMoney(LATE_PAYMENT_FLAT_FEE_CENTS);
  if (contactId === null || isBusiness.data === undefined) return null;
  if (!isBusiness.data) {
    return <p className="text-meta m-0 text-muted">{dunningText('feeConsumerNote', { amount })}</p>;
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        variant="secondary"
        size="sm"
        onClick={() => {
          onUse(LATE_PAYMENT_FLAT_FEE_CENTS);
        }}
      >
        {dunningText('feeFlat', { amount })}
      </Button>
      <p className="text-meta m-0 text-muted">{dunningText('feeFlatHint', { amount })}</p>
    </div>
  );
}

function CreateForm({
  target,
  levels,
  onCreated,
}: {
  target: CreateNoticeTarget;
  levels: readonly DunningLevel[];
  onCreated: (notice: DunningNotice) => void;
}) {
  const create = useCreateNotice();
  const start = levels.find((level) => level.level === target.level) ?? levels[0];
  const [form, setForm] = useState<Form | null>(start ? formOf(start) : null);
  const [error, setError] = useState<string | null>(null);
  if (form === null) return null;

  const total = target.openCents + (form.feeCents ?? 0) + (form.interestCents ?? 0);
  const ready = form.paymentDeadline !== null && form.letterText.trim() !== '';

  const submit = async () => {
    if (!ready || form.paymentDeadline === null) return;
    setError(null);
    try {
      const result = await create.mutateAsync({
        invoiceId: target.invoiceId,
        level: form.level,
        paymentDeadline: form.paymentDeadline,
        feeCents: form.feeCents ?? 0,
        interestCents: form.interestCents ?? 0,
        letterText: form.letterText,
      });
      toast({
        tone: 'positive',
        title: result.created ? dunningText('created') : dunningText('createdExisting'),
      });
      onCreated(result.notice);
    } catch (caught) {
      setError(errorText(caught));
    }
  };

  return (
    <DialogContent
      title={`${dunningText('createTitle')} · ${target.number}`}
      description={dunningText('createDescription')}
      busy={create.isPending}
      footer={
        <DialogFooter
          note={error ?? dunningText('totalLine', { amount: formatMoney(total) })}
          confirm={{
            label: dunningText('createConfirm'),
            type: 'submit',
            form: FORM_ID,
            loading: create.isPending,
            disabled: !ready,
          }}
        />
      }
    >
      <form
        id={FORM_ID}
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <FormField label={dunningText('fieldLevel')} required>
          <Select
            value={String(form.level)}
            options={levels.map((level) => ({
              value: String(level.level),
              label: level.name,
              meta: dunningText('levelMeta', { count: level.daysAfterDue }),
            }))}
            onValueChange={(value) => {
              const next = levels.find((level) => String(level.level) === value);
              if (next) {
                setForm({
                  ...form,
                  level: next.level,
                  feeCents: next.feeCents,
                  letterText: next.letterText,
                });
              }
            }}
          />
        </FormField>
        <FormField label={dunningText('fieldDeadline')} required>
          <DateInput
            value={form.paymentDeadline}
            min={today()}
            onValueChange={(value) => {
              setForm({ ...form, paymentDeadline: value });
            }}
          />
        </FormField>
        <div className="grid grid-cols-2 gap-4">
          <FormField label={dunningText('fieldFee')} hint={dunningText('feeHint')}>
            <MoneyInput
              value={form.feeCents}
              onValueChange={(cents) => {
                setForm({ ...form, feeCents: cents });
              }}
            />
          </FormField>
          <FormField label={dunningText('fieldInterest')}>
            <MoneyInput
              value={form.interestCents}
              onValueChange={(cents) => {
                setForm({ ...form, interestCents: cents });
              }}
            />
          </FormField>
        </div>
        <FlatFee
          contactId={target.contactId}
          onUse={(cents) => {
            setForm({ ...form, feeCents: cents });
          }}
        />
        <FormField label={dunningText('fieldLetter')} hint={dunningText('letterHint')} required>
          <Input
            multiline
            rows={8}
            value={form.letterText}
            onChange={(event) => {
              setForm({ ...form, letterText: event.target.value });
            }}
          />
        </FormField>
      </form>
    </DialogContent>
  );
}

export function CreateNoticeDialog({ target, onOpenChange, onCreated }: CreateNoticeDialogProps) {
  const client = useApiClient();
  const settings = useQuery({ ...dunningSettingsOptions(client), enabled: target !== null });
  return (
    <Dialog variant="form" open={target !== null} onOpenChange={onOpenChange}>
      {target && settings.data ? (
        <CreateForm
          key={target.invoiceId}
          target={target}
          levels={settings.data.levels}
          onCreated={onCreated}
        />
      ) : null}
    </Dialog>
  );
}
