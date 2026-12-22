// `/offers/new`: one draft is created – once, even when React renders twice – and the person goes
// on in its editor.
import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { Button, EmptyState, Skeleton } from '../../ui/index.ts';
import { useCreateOffer } from './api.ts';
import { offerText } from './offers.messages.ts';

export function NewOfferPage() {
  const navigate = useNavigate();
  const { mutateAsync } = useCreateOffer();
  const started = useRef(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void mutateAsync()
      .then((draft) =>
        navigate({ to: '/offers/$offerId/edit', params: { offerId: draft.id }, replace: true }),
      )
      .catch(() => {
        setFailed(true);
      });
  }, [mutateAsync, navigate]);

  if (failed) {
    return (
      <EmptyState
        kind="error"
        title={offerText('createFailed')}
        actions={
          <Button variant="secondary" asChild>
            <Link to="/offers">{offerText('backToList')}</Link>
          </Button>
        }
      />
    );
  }
  return (
    <div role="status" aria-label={offerText('creating')} className="flex flex-col gap-4">
      <Skeleton width="40%" />
      <span className="sr-only">{offerText('creating')}</span>
    </div>
  );
}
