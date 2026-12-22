// `/receipts/$receiptId`: one route for the whole life of a receipt. A draft opens its editor;
// everything else (finalized, paid, cancelled) opens the read-only view. When the draft is
// finalized, the answer replaces what the page holds and the view takes over without a jump.
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { isApiError, useApiClient } from '../../api/index.ts';
import { Button, EmptyState, Skeleton } from '../../ui/index.ts';
import { receiptOptions } from './api.ts';
import { ReceiptDetail } from './ReceiptDetail.tsx';
import { ReceiptEditor } from './ReceiptEditor.tsx';
import { receiptText } from './receipts.messages.ts';

export type ReceiptPageProps = {
  /** Test seam: how long after the last change the draft is saved. */
  autosaveDelayMs?: number;
};

function Loading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <Skeleton width="40%" />
      <Skeleton width="70%" />
      <Skeleton width="55%" />
    </div>
  );
}

export function ReceiptPage({ autosaveDelayMs }: ReceiptPageProps) {
  const params: Record<string, unknown> = useParams({ strict: false });
  const receiptId = typeof params['receiptId'] === 'string' ? params['receiptId'] : '';
  const client = useApiClient();
  const [reload, setReload] = useState(0);
  const query = useQuery({ ...receiptOptions(client, receiptId), staleTime: 0 });

  if (query.isPending) return <Loading />;
  if (query.data === undefined) {
    const missing = isApiError(query.error) && query.error.status === 404;
    return (
      <EmptyState
        kind="error"
        title={missing ? receiptText('notFoundTitle') : receiptText('loadFailedTitle')}
        description={missing ? receiptText('notFoundText') : receiptText('errorText')}
        actions={
          missing ? (
            <Button variant="secondary" asChild>
              <Link to="/receipts">{receiptText('backToList')}</Link>
            </Button>
          ) : (
            <Button
              variant="secondary"
              onClick={() => {
                void query.refetch();
              }}
            >
              {receiptText('retry')}
            </Button>
          )
        }
      />
    );
  }

  const receipt = query.data;
  if (receipt.status !== 'draft') return <ReceiptDetail receipt={receipt} />;
  // A draft read from an older answer is read again before it is edited: the form starts from
  // what the server holds now, so the first save does not meet a stale revision.
  if (!query.isFetchedAfterMount) return <Loading />;
  return (
    <ReceiptEditor
      key={`${receiptId}:${String(reload)}`}
      receipt={receipt}
      {...(autosaveDelayMs === undefined ? {} : { autosaveDelayMs })}
      onReload={() => {
        void query.refetch().then(() => {
          setReload((count) => count + 1);
        });
      }}
    />
  );
}
