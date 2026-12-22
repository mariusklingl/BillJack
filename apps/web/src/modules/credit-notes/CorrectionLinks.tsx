// R-KOR-07: the corrections of an invoice, as a card on its page – each with a link to its own
// page. Used by the invoices module through `public.ts`.
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useMemo } from 'react';
import { useApiClient } from '../../api/index.ts';
import { Amount, Card, KeyValueList, Skeleton, StatusBadge } from '../../ui/index.ts';
import { correctionListOptions } from './api.ts';
import { correctionText } from './corrections.messages.ts';
import { correctionBadge } from './status.ts';

export function CorrectionLinks({ invoiceId }: { readonly invoiceId: string }) {
  const client = useApiClient();
  const query = useInfiniteQuery(
    correctionListOptions(client, { tab: 'all', q: '', invoiceId }, 20),
  );
  const items = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);
  // Nothing to show while there is no correction: the card would only take room.
  if (query.isSuccess && items.length === 0) return null;
  return (
    <Card title={correctionText('linksTitle')}>
      <Card.Section>
        {query.isPending ? (
          <Skeleton width="60%" />
        ) : query.isError ? (
          <p className="m-0 text-muted">{correctionText('linksLoadFailed')}</p>
        ) : (
          <KeyValueList
            aria-label={correctionText('linksTitle')}
            items={items.map((item) => {
              const badge = correctionBadge(item.status);
              return {
                label: correctionText(
                  item.correctionKind === 'cancellation' ? 'kindCancellation' : 'kindPartial',
                ),
                value: (
                  <Link
                    to="/corrections/$correctionId"
                    params={{ correctionId: item.id }}
                    className="text-link"
                  >
                    {item.number ?? correctionText('draftNumber')}
                  </Link>
                ),
                sub: (
                  <span className="inline-flex items-center gap-2">
                    <Amount value={item.grossCents} />
                    <StatusBadge status={badge.status} variant="plain">
                      {badge.label}
                    </StatusBadge>
                  </span>
                ),
              };
            })}
          />
        )}
      </Card.Section>
    </Card>
  );
}
