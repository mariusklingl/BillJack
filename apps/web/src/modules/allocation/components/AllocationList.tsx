// What is allocated to a bank line, an invoice or a receipt (ALC-03, R-ZUO-06): one row per
// allocation with its document, amount, day and origin; a released allocation stays visible with
// its counter-entry. "Lösen" asks first and writes a counter-entry; a locked year switches it off.
import type { Allocation } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useApiClient, useCan } from '../../../api/index.ts';
import { Amount, Badge, Button, formatDate, Skeleton } from '../../../ui/index.ts';
import { allocationText, KIND_TEXT, SOURCE_TEXT } from '../allocation.messages.ts';
import { allocationsOfOptions, documentLabelOptions, periodLocksOptions } from '../api.ts';
import { yearOf } from '../view.ts';
import { ReverseDialog } from './ReverseDialog.tsx';
import { RuleFromAllocation } from './RuleFromAllocation.tsx';

export type AllocationOwner =
  | { readonly transactionId: string }
  | { readonly invoiceId: string }
  | { readonly receiptId: string };

/** The document or category a row points to, as a link with its number. */
function Counterpart({ allocation, owner }: { allocation: Allocation; owner: AllocationOwner }) {
  const client = useApiClient();
  const ownerIsTransaction = 'transactionId' in owner;
  const type = allocation.targetType;
  const label = useQuery({
    ...documentLabelOptions(client, type, allocation.targetId),
    enabled: ownerIsTransaction,
  });
  if (!ownerIsTransaction) {
    return allocation.transactionId ? (
      <Link to="/allocation" search={{ tx: allocation.transactionId }} className="text-link">
        {allocationText('allocationLinkTransaction', { date: formatDate(allocation.recognizedOn) })}
      </Link>
    ) : (
      <span>{allocationText('allocationKindWriteoff')}</span>
    );
  }
  if (type === 'invoice') {
    return (
      <Link
        to="/invoices/$invoiceId"
        params={{ invoiceId: allocation.targetId }}
        className="text-link"
      >
        {label.data
          ? allocationText('allocationLinkInvoice', { number: label.data })
          : allocationText('allocationLinkInvoiceGeneric')}
      </Link>
    );
  }
  if (type === 'receipt') {
    return (
      <Link
        to="/receipts/$receiptId"
        params={{ receiptId: allocation.targetId }}
        className="text-link"
      >
        {label.data
          ? allocationText('allocationLinkReceipt', { number: label.data })
          : allocationText('allocationLinkReceiptGeneric')}
      </Link>
    );
  }
  return <span>{allocationText('allocationLinkCategoryGeneric')}</span>;
}

export function AllocationList({ owner }: { readonly owner: AllocationOwner }) {
  const client = useApiClient();
  const canWrite = useCan('write');
  const query = useQuery(allocationsOfOptions(client, owner));
  const locks = useQuery(periodLocksOptions(client));
  const [reversing, setReversing] = useState<Allocation | null>(null);
  const [rule, setRule] = useState<string | null>(null);
  if (query.isPending) return <Skeleton width="60%" />;
  if (query.isError) {
    return <p className="m-0 text-muted">{allocationText('allocationsLoadError')}</p>;
  }
  const items = query.data.items;
  if (items.length === 0) {
    const key = 'transactionId' in owner ? 'cardEmptyTransaction' : 'cardEmptyInvoice';
    return <p className="m-0 text-muted">{allocationText(key)}</p>;
  }
  const lockedYears = new Set((locks.data?.items ?? []).map((lock) => lock.taxYear));

  return (
    <>
      <ul
        aria-label={allocationText('allocationsLabel')}
        className="m-0 flex list-none flex-col gap-3 p-0"
      >
        {items.map((allocation) => {
          const reversed = allocation.reversedByAllocationId !== null;
          const counter = allocation.reversesAllocationId !== null;
          const locked = lockedYears.has(yearOf(allocation.recognizedOn));
          const releasable = canWrite && !reversed && !counter && !locked;
          const ruleable = canWrite && !reversed && !counter && allocation.transactionId !== null;
          return (
            <li key={allocation.id} className="flex flex-col gap-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className={reversed ? 'text-muted line-through' : undefined}>
                  <Counterpart allocation={allocation} owner={owner} />
                </span>
                <Amount value={allocation.amountCents} sign="always" />
              </div>
              <div className="text-meta flex flex-wrap items-center gap-x-2 text-muted">
                <span>{allocationText(KIND_TEXT[allocation.kind])}</span>
                <span>· {formatDate(allocation.recognizedOn)}</span>
                <span>· {allocationText(SOURCE_TEXT[allocation.source])}</span>
                {reversed ? (
                  <Badge tone="neutral">{allocationText('allocationReversed')}</Badge>
                ) : null}
                {counter ? (
                  <Badge tone="neutral">{allocationText('allocationReversal')}</Badge>
                ) : null}
                {allocation.recognizedReason === 'ten_day_rule' ? (
                  <span>
                    ·{' '}
                    {allocationText('allocationRecognizedTenDay', {
                      date: formatDate(allocation.recognizedOn),
                    })}
                  </span>
                ) : null}
                {allocation.note ? (
                  <span>· {allocationText('allocationNote', { note: allocation.note })}</span>
                ) : null}
              </div>
              {releasable || ruleable ? (
                <div className="flex gap-3">
                  {releasable ? (
                    <Button
                      variant="link"
                      aria-label={allocationText('actionReverseLabel', {
                        what: allocationText(KIND_TEXT[allocation.kind]),
                      })}
                      onClick={() => {
                        setReversing(allocation);
                      }}
                    >
                      {allocationText('actionReverse')}
                    </Button>
                  ) : null}
                  {ruleable && allocation.kind !== 'writeoff' ? (
                    <Button
                      variant="link"
                      onClick={() => {
                        setRule(allocation.id);
                      }}
                    >
                      {allocationText('actionMakeRule')}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {reversing ? (
        <ReverseDialog
          allocation={reversing}
          what={allocationText(KIND_TEXT[reversing.kind])}
          onClose={() => {
            setReversing(null);
          }}
          onDone={() => {
            setReversing(null);
          }}
        />
      ) : null}
      {rule ? (
        <RuleFromAllocation
          allocationId={rule}
          onClose={() => {
            setRule(null);
          }}
        />
      ) : null}
    </>
  );
}
