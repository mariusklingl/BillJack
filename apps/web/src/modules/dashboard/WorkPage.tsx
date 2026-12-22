// SCR-04: everything that waits for a person, most urgent first. The entries come from the
// modules (PLT-05); this page only shows them.
import { useQuery } from '@tanstack/react-query';
import { useApiClient } from '../../api/index.ts';
import { Button, EmptyState, PageHeader, Skeleton } from '../../ui/index.ts';
import { workItemsOptions } from './api.ts';
import { dashboardText } from './dashboard.messages.ts';
import { WorkList } from './WorkList.tsx';

export function WorkPage() {
  const client = useApiClient();
  const query = useQuery(workItemsOptions(client));
  const items = query.data?.items ?? [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={dashboardText('workTitle')} />
      {query.isError ? (
        <EmptyState
          kind="error"
          title={dashboardText('workErrorTitle')}
          actions={
            <Button
              variant="secondary"
              onClick={() => {
                void query.refetch();
              }}
            >
              {dashboardText('retry')}
            </Button>
          }
        />
      ) : query.isPending ? (
        <Skeleton shape="block" aria-label={dashboardText('workTitle')} />
      ) : items.length === 0 ? (
        <EmptyState
          kind="done"
          title={dashboardText('workEmptyTitle')}
          description={dashboardText('workEmptyText')}
        />
      ) : (
        // The page heading already names the list: no second heading here.
        <div className="border-t-hairline border-line-total">
          <WorkList items={items} label={dashboardText('workTitle')} />
        </div>
      )}
    </div>
  );
}
