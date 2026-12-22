import type { ReactNode } from 'react';
import { Banner } from '../../primitives/Banner/index.ts';
import { Button } from '../../primitives/Button/index.ts';
import { Card } from '../../primitives/Card/index.ts';
import { Skeleton, SkeletonStatus } from '../../primitives/Skeleton/index.ts';
import { EmptyState } from '../../patterns/EmptyState/index.ts';
import { PageHeader, PageHeaderAside } from '../../patterns/PageHeader/index.ts';

// Shared by the five page-type galleries. Not a block of the library: it only exists to show pages.

export function ErrorBanner({ title }: { title: string }) {
  return (
    <Banner
      tone="critical"
      title={title}
      action={
        <Button variant="secondary" size="sm">
          Erneut versuchen
        </Button>
      }
    />
  );
}

/** A loading page: the header is real, the content is skeleton. */
export function LoadingBody({ what, children }: { what: string; children?: ReactNode }) {
  return (
    <div aria-busy="true" className="flex flex-col gap-4">
      <SkeletonStatus>{`${what} werden geladen`}</SkeletonStatus>
      {children ?? (
        <>
          <Skeleton shape="title" width="40%" />
          <Skeleton shape="block" />
          <Skeleton shape="block" />
        </>
      )}
    </div>
  );
}

export function SampleHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <PageHeader title={title} aside={action ? <PageHeaderAside actions={action} /> : undefined} />
  );
}

export function SampleCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card size="sm" title={title}>
      <Card.Section>
        <p className="text-body m-0">{children}</p>
      </Card.Section>
    </Card>
  );
}

/** PLACEHOLDER (DocumentViewer, later in this package): a sheet on the tray. */
export function SheetPlaceholder({ label }: { label: string }) {
  return (
    <div
      role="img"
      aria-label={label}
      className="flex aspect-a4 w-full items-center justify-center rounded-panel bg-surface-tray text-meta text-muted"
    >
      {label}
    </div>
  );
}

export const NARROW_NOTICE = (
  <EmptyState
    title="Am Telefon nicht vorgesehen"
    description="Dieses Formular ist für den Computer gebaut. Öffne es dort weiter."
    actions={<Button variant="secondary">Zurück zur Liste</Button>}
  />
);
