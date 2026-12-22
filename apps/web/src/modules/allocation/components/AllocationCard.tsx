// The allocations on the page of a bank line, an invoice or a receipt (ALC-03). Other modules use
// this card through `public.ts`; nothing here knows their pages.
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useApiClient, useCan } from '../../../api/index.ts';
import { Button, Card } from '../../../ui/index.ts';
import { allocationText } from '../allocation.messages.ts';
import { companyOptions } from '../api.ts';
import { AllocationList, type AllocationOwner } from './AllocationList.tsx';
import { useState } from 'react';
import { WriteOffDialog } from './WriteOffDialog.tsx';

export type AllocationCardProps = {
  readonly owner: AllocationOwner;
  /** What is still open on the invoice or receipt: offers "Rest ausbuchen" for small amounts. */
  readonly openCents?: number;
  readonly number?: string | null;
  /** Without the frame, for a sheet that has its own section title. */
  readonly bare?: boolean;
};

export function AllocationCard({
  owner,
  openCents = 0,
  number = null,
  bare = false,
}: AllocationCardProps) {
  const client = useApiClient();
  const canWrite = useCan('write');
  const navigate = useNavigate();
  const [writeOff, setWriteOff] = useState(false);
  const company = useQuery({ ...companyOptions(client), enabled: openCents > 0 && canWrite });
  const limit = company.data?.writeoffLimitCents ?? 0;
  const target =
    'invoiceId' in owner
      ? { type: 'invoice' as const, id: owner.invoiceId }
      : 'receiptId' in owner
        ? { type: 'receipt' as const, id: owner.receiptId }
        : null;
  const canWriteOff =
    target !== null && canWrite && openCents > 0 && limit > 0 && openCents <= limit;

  const body = (
    <div className="flex flex-col gap-3">
      <AllocationList owner={owner} />
      {'transactionId' in owner && canWrite ? (
        <div>
          <Button
            variant="link"
            onClick={() => {
              void navigate({ to: '/allocation', search: { tx: owner.transactionId } });
            }}
          >
            {allocationText('cardGoAllocate')}
          </Button>
        </div>
      ) : null}
      {canWriteOff ? (
        <div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setWriteOff(true);
            }}
          >
            {allocationText('writeoffTitle')}
          </Button>
        </div>
      ) : null}
      {writeOff && target ? (
        <WriteOffDialog
          target={{ ...target, number, openCents }}
          limitCents={limit}
          onClose={() => {
            setWriteOff(false);
          }}
          onDone={() => {
            setWriteOff(false);
          }}
        />
      ) : null}
    </div>
  );
  if (bare) return body;
  return (
    <Card
      title={allocationText(
        'transactionId' in owner ? 'cardTitleTransaction' : 'cardTitleDocument',
      )}
    >
      <Card.Section>{body}</Card.Section>
    </Card>
  );
}
