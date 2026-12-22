// `/invoices/new`: the command "Neue Rechnung" lands here. One draft is created – once, even when
// React renders twice – and the person goes on in its editor.
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Button, EmptyState, Skeleton } from '../../ui/index.ts';
import { useCreateDraft } from './api.ts';
import { invoiceText } from './invoices.messages.ts';

export function NewInvoicePage() {
  const navigate = useNavigate();
  const create = useCreateDraft();
  const started = useRef(false);
  const [failed, setFailed] = useState(false);
  const { mutateAsync } = create;

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void mutateAsync()
      .then((draft) =>
        navigate({
          to: '/invoices/$invoiceId/edit',
          params: { invoiceId: draft.id },
          replace: true,
        }),
      )
      .catch(() => {
        setFailed(true);
      });
  }, [mutateAsync, navigate]);

  if (failed) {
    return (
      <EmptyState
        kind="error"
        title={invoiceText('createFailed')}
        actions={
          <Button variant="secondary" asChild>
            <Link to="/invoices">{invoiceText('backToList')}</Link>
          </Button>
        }
      />
    );
  }
  return (
    <div role="status" aria-label={invoiceText('creating')} className="flex flex-col gap-4">
      <Skeleton width="40%" />
      <span className="sr-only">{invoiceText('creating')}</span>
    </div>
  );
}
