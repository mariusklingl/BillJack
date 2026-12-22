// `/receipts/new`: the command "Beleg erfassen" lands here. One draft without a file is created –
// once, even when React renders twice – and the person goes on in its editor.
import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { Button, EmptyState, Skeleton } from '../../ui/index.ts';
import { useCreateDraft } from './api.ts';
import { receiptText } from './receipts.messages.ts';

export function NewReceiptPage() {
  const navigate = useNavigate();
  const create = useCreateDraft();
  const started = useRef(false);
  const [failed, setFailed] = useState(false);
  const { mutateAsync } = create;

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void mutateAsync({ source: 'manual', direction: 'expense' })
      .then((draft) =>
        navigate({ to: '/receipts/$receiptId', params: { receiptId: draft.id }, replace: true }),
      )
      .catch(() => {
        setFailed(true);
      });
  }, [mutateAsync, navigate]);

  if (failed) {
    return (
      <EmptyState
        kind="error"
        title={receiptText('createFailed')}
        actions={
          <Button variant="secondary" asChild>
            <Link to="/receipts">{receiptText('backToList')}</Link>
          </Button>
        }
      />
    );
  }
  return (
    <div role="status" aria-label={receiptText('creatingDraft')} className="flex flex-col gap-4">
      <Skeleton width="40%" />
      <span className="sr-only">{receiptText('creatingDraft')}</span>
    </div>
  );
}
