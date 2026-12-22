import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Banner, Button, Skeleton, SkeletonStatus } from '../../../ui/index.ts';
import { settingsText } from '../settings.messages.ts';

/** The three states every page has besides its content: loading, error (with retry), data. */
export function QueryBoundary<Data>({
  query,
  what = settingsText('loading'),
  children,
}: {
  query: Pick<UseQueryResult<Data>, 'data' | 'isPending' | 'isError' | 'refetch'>;
  /** Announced while loading, e.g. "Einstellungen werden geladen". */
  what?: string;
  children: (data: Data) => ReactNode;
}) {
  if (query.isPending) {
    return (
      <div aria-busy="true" className="flex flex-col gap-4">
        <SkeletonStatus>{what}</SkeletonStatus>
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
        title={settingsText('loadFailed')}
        action={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void query.refetch();
            }}
          >
            {settingsText('retry')}
          </Button>
        }
      >
        {settingsText('loadFailedText')}
      </Banner>
    );
  }
  return <>{children(query.data)}</>;
}
