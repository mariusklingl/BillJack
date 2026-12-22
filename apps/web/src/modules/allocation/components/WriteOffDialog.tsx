// Closing the small rest of a document without money (ALC-04, R-ZUO-04): only up to the limit of
// the settings, always with a reason. The limit comes from the company settings, never from here.
import type { MatchCandidate } from '@billjack/contracts';
import { useState } from 'react';
import {
  Banner,
  Dialog,
  DialogContent,
  DialogFooter,
  FormField,
  formatMoney,
  Input,
  toast,
} from '../../../ui/index.ts';
import { allocationText } from '../allocation.messages.ts';
import { useCloseRest } from '../api.ts';
import { allocationNotice, type AllocationNotice } from '../errors.ts';

export type WriteOffDialogProps = {
  readonly target: {
    readonly type: MatchCandidate['type'];
    readonly id: string;
    readonly number: string | null;
    readonly openCents: number;
  };
  readonly limitCents: number;
  readonly onClose: () => void;
  readonly onDone: () => void;
};

export function WriteOffDialog({ target, limitCents, onClose, onDone }: WriteOffDialogProps) {
  const closeRest = useCloseRest();
  const [reason, setReason] = useState(allocationText('allocateWriteoffReasonDefault'));
  const [submitted, setSubmitted] = useState(false);
  const [notice, setNotice] = useState<AllocationNotice | null>(null);
  const off = limitCents <= 0;
  const tooLarge = target.openCents > limitCents;
  const number = target.number ?? allocationText('candNoNumber');

  const confirm = async () => {
    setSubmitted(true);
    setNotice(null);
    if (off || tooLarge || reason.trim() === '' || closeRest.isPending) return;
    try {
      await closeRest.mutateAsync({
        target: { type: target.type, id: target.id },
        kind: 'writeoff',
        reason: reason.trim(),
      });
    } catch (error) {
      setNotice(allocationNotice(error));
      return;
    }
    toast({ tone: 'positive', title: allocationText('writeoffDone') });
    onDone();
  };

  return (
    <Dialog
      variant="form"
      open
      onOpenChange={(open) => {
        if (!open && !closeRest.isPending) onClose();
      }}
    >
      <DialogContent
        busy={closeRest.isPending}
        title={allocationText('writeoffTitle')}
        description={allocationText('writeoffDescription', {
          rest: formatMoney(target.openCents),
          number,
        })}
        footer={
          <DialogFooter
            confirm={{
              label: allocationText('writeoffConfirm'),
              loading: closeRest.isPending,
              disabled: off || tooLarge,
              onClick: () => {
                void confirm();
              },
            }}
          />
        }
      >
        <div className="flex flex-col gap-4">
          {notice ? (
            <Banner variant="inline" tone="critical" title={notice.title}>
              {notice.text}
            </Banner>
          ) : null}
          {off ? (
            <Banner variant="inline" tone="info" title={allocationText('writeoffLimitOff')} />
          ) : tooLarge ? (
            <Banner
              variant="inline"
              tone="warning"
              title={allocationText('errWriteoffLimit', {
                limit: formatMoney(limitCents),
                rest: formatMoney(target.openCents),
              })}
            >
              {allocationText('errWriteoffLimitText')}
            </Banner>
          ) : (
            <p className="text-meta m-0 text-muted">
              {allocationText('writeoffLimitNote', { limit: formatMoney(limitCents) })}
            </p>
          )}
          <FormField
            label={allocationText('writeoffReason')}
            error={
              submitted && reason.trim() === ''
                ? allocationText('allocateWriteoffReasonNeeded')
                : undefined
            }
          >
            <Input
              value={reason}
              maxLength={500}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
          </FormField>
          <p className="text-meta m-0 text-muted">
            {allocationText('writeoffConsequence', { number })}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
