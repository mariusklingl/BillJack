// Cancelling a finalized receipt (R-BEL-03): a reason is required, and the person may enter the
// receipt again at once – the new draft carries the same content and the same file. When a
// payment is allocated to the receipt, cancelling is refused (RECEIPT_HAS_PAYMENTS): the
// allocation has to be released first.
import type { Receipt } from '@billjack/contracts';
import { useState } from 'react';
import { isApiError } from '../../../api/index.ts';
import {
  Banner,
  Checkbox,
  Dialog,
  DialogContent,
  DialogFooter,
  FormField,
  Input,
} from '../../../ui/index.ts';
import { useCancelReceipt } from '../api.ts';
import { receiptText } from '../receipts.messages.ts';

type Props = {
  receiptId: string;
  onClose: () => void;
  /** Done: the cancelled receipt, and the new draft when it was entered again. */
  onCancelled: (result: { receipt: Receipt; draft: Receipt | null }) => void;
};

function failureText(error: unknown): string {
  if (isApiError(error)) {
    if (error.code === 'RECEIPT_HAS_PAYMENTS') return receiptText('cancelHasPayments');
    if (error.code === 'RECEIPT_NOT_FINALIZED') return receiptText('cancelNotFinalized');
    if (error.code === 'RECEIPT_ALREADY_CANCELLED') return receiptText('cancelAlready');
  }
  return receiptText('cancelFailed');
}

export function CancelDialog({ receiptId, onClose, onCancelled }: Props) {
  const cancel = useCancelReceipt(receiptId);
  const [reason, setReason] = useState('');
  const [reenter, setReenter] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const missing = reason.trim() === '';

  const confirm = async () => {
    setSubmitted(true);
    if (missing) return;
    setFailure(null);
    try {
      onCancelled(await cancel.mutateAsync({ reason: reason.trim(), reenter }));
    } catch (error) {
      setFailure(failureText(error));
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !cancel.isPending && onClose()}>
      <DialogContent
        busy={cancel.isPending}
        tone="critical"
        title={receiptText('cancelTitle')}
        description={receiptText('cancelText')}
        footer={
          <DialogFooter
            tone="critical"
            cancelLabel={receiptText('cancelCancel')}
            confirm={{
              label: receiptText('cancelConfirm'),
              loading: cancel.isPending,
              onClick: () => {
                void confirm();
              },
            }}
          />
        }
      >
        <div className="flex flex-col gap-4">
          {failure ? <Banner variant="inline" tone="critical" title={failure} /> : null}
          <FormField
            label={receiptText('cancelReason')}
            required
            hint={receiptText('cancelReasonHint')}
            {...(submitted && missing ? { error: receiptText('cancelReasonRequired') } : {})}
          >
            <Input
              multiline
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
          </FormField>
          <Checkbox
            label={receiptText('cancelReenter')}
            description={receiptText('cancelReenterHint')}
            checked={reenter}
            onCheckedChange={setReenter}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
