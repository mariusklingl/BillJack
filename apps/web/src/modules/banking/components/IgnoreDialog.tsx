// Ignoring a movement asks why (R-EUR-05): an ignored income is no income in the EÜR, so the
// reason is chosen from a short list and "Sonstiges" needs a few words. Taking it back needs no
// reason. Used by the bank list and the allocation workbench.
import {
  SELECTABLE_IGNORE_REASONS,
  type IgnoreTransactionRequest,
  type TransactionIgnoreReason,
} from '@billjack/contracts';
import { useState } from 'react';
import {
  Banner,
  Dialog,
  DialogContent,
  DialogFooter,
  FormField,
  Input,
  Radio,
  RadioGroup,
} from '../../../ui/index.ts';
import { bankText, IGNORE_REASON_TEXT } from '../bank.messages.ts';

type Selectable = (typeof SELECTABLE_IGNORE_REASONS)[number];

const isSelectable = (value: string): value is Selectable =>
  (SELECTABLE_IGNORE_REASONS as readonly string[]).includes(value);

export type IgnoreDialogProps = {
  /** Money in: the dialog says that it stays visible in the EÜR as ignored income. */
  readonly income: boolean;
  readonly busy: boolean;
  /** What went wrong on the last try, in words. */
  readonly problem?: string | null;
  readonly onConfirm: (request: IgnoreTransactionRequest) => void;
  readonly onClose: () => void;
};

export function IgnoreDialog({ income, busy, problem, onConfirm, onClose }: IgnoreDialogProps) {
  const [reason, setReason] = useState<Selectable | null>(null);
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const noteMissing = reason === 'other' && note.trim() === '';

  const confirm = () => {
    setTried(true);
    if (reason === null || noteMissing || busy) return;
    onConfirm({ reason, note: reason === 'other' ? note.trim() : null });
  };

  return (
    <Dialog
      variant="confirm"
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        busy={busy}
        title={bankText('ignoreTitle')}
        description={bankText(income ? 'ignoreIncomeText' : 'ignoreText')}
        footer={
          <DialogFooter
            confirm={{
              label: bankText('ignore'),
              loading: busy,
              onClick: confirm,
            }}
          />
        }
      >
        <div className="flex flex-col gap-4">
          {problem ? <Banner variant="inline" tone="critical" title={problem} /> : null}
          <FormField
            label={bankText('ignoreReason')}
            required
            {...(tried && reason === null ? { error: bankText('ignoreReasonMissing') } : {})}
          >
            <RadioGroup
              aria-label={bankText('ignoreReason')}
              value={reason ?? ''}
              onValueChange={(value) => {
                if (isSelectable(value)) setReason(value);
              }}
            >
              {SELECTABLE_IGNORE_REASONS.map((value) => (
                <Radio key={value} value={value} label={ignoreReasonText(value)} />
              ))}
            </RadioGroup>
          </FormField>
          {reason === 'other' ? (
            <FormField
              label={bankText('ignoreNote')}
              required
              {...(tried && noteMissing ? { error: bankText('ignoreNoteMissing') } : {})}
            >
              <Input
                value={note}
                maxLength={500}
                onChange={(event) => {
                  setNote(event.target.value);
                }}
              />
            </FormField>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The reason an ignored movement carries, in words. */
export function ignoreReasonText(reason: TransactionIgnoreReason): string {
  return bankText(IGNORE_REASON_TEXT[reason]);
}
