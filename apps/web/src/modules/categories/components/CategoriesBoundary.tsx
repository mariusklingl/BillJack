import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Banner, Button, Skeleton, SkeletonStatus } from '../../../ui/index.ts';
import { categoryText } from '../categories.messages.ts';

// UI-CANDIDATE: the same three states (loading, error with retry, data) exist as `QueryBoundary`
// in the settings module; a shared block would save this copy.
export function CategoriesBoundary<Data>({
  query,
  children,
}: {
  query: Pick<UseQueryResult<Data>, 'data' | 'isPending' | 'isError' | 'refetch'>;
  children: (data: Data) => ReactNode;
}) {
  if (query.isPending) {
    return (
      <div aria-busy="true" className="flex flex-col gap-4">
        <SkeletonStatus>{categoryText('loading')}</SkeletonStatus>
        <Skeleton shape="title" width="40%" />
        <Skeleton shape="block" />
        <Skeleton shape="block" />
      </div>
    );
  }
  if (query.isError || query.data === undefined) {
    return (
      <Banner
        tone="critical"
        title={categoryText('loadFailed')}
        action={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void query.refetch();
            }}
          >
            {categoryText('retry')}
          </Button>
        }
      >
        {categoryText('loadFailedText')}
      </Banner>
    );
  }
  return <>{children(query.data)}</>;
}
