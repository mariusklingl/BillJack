// Releasing an allocation (R-ZUO-06): confirmed first, written as a counter-entry. The reason is
// optional. Nothing is deleted.
import type { Allocation } from '@billjack/contracts';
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
import { useReverseAllocation } from '../api.ts';
import { allocationNotice, type AllocationNotice } from '../errors.ts';

export type ReverseDialogProps = {
  readonly allocation: Pick<Allocation, 'id' | 'amountCents'>;
  /** What is released, in words ("Rechnung RE-1"). */
  readonly what: string;
  readonly onClose: () => void;
  readonly onDone: () => void;
};

export function ReverseDialog({ allocation, what, onClose, onDone }: ReverseDialogProps) {
  const reverse = useReverseAllocation();
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState<AllocationNotice | null>(null);

  const confirm = async () => {
    setNotice(null);
    if (reverse.isPending) return;
    try {
      await reverse.mutateAsync({
        id: allocation.id,
        reason: reason.trim() === '' ? null : reason.trim(),
      });
    } catch (error) {
      setNotice(allocationNotice(error));
      return;
    }
    toast({ tone: 'positive', title: allocationText('reverseDone') });
    onDone();
  };

  return (
    <Dialog
      variant="confirm"
      open
      onOpenChange={(open) => {
        if (!open && !reverse.isPending) onClose();
      }}
    >
      <DialogContent
        busy={reverse.isPending}
        title={allocationText('reverseTitle')}
        description={allocationText('reverseDescription', {
          what,
          amount: formatMoney(Math.abs(allocation.amountCents)),
        })}
        footer={
          <DialogFooter
            confirm={{
              label: allocationText('reverseConfirm'),
              loading: reverse.isPending,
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
          <FormField label={allocationText('reverseReason')}>
            <Input
              value={reason}
              maxLength={500}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
          </FormField>
        </div>
      </DialogContent>
    </Dialog>
  );
}
