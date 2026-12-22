// Einstellungen › Datenübernahme (MIG-01 … MIG-05): the start values of the
// number ranges first, then contacts, products and old invoices, and the reconciliation. Owners
// and administrators only (`manage`); everybody else reads why.
import { useQuery } from '@tanstack/react-query';
import { useApiClient, useCan } from '../../api/index.ts';
import { Banner, Button, Skeleton, SkeletonStatus } from '../../ui/index.ts';
import { SettingsFrame } from '../settings/public.ts';
import { summaryOptions } from './api.ts';
import { CsvImportPanel } from './CsvImportPanel.tsx';
import { LegacyPanel } from './LegacyPanel.tsx';
import { migrationText } from './migration.messages.ts';
import { NumbersPanel } from './NumbersPanel.tsx';
import { SummaryPanel } from './SummaryPanel.tsx';

export function MigrationPage() {
  const client = useApiClient();
  const canManage = useCan('manage');
  const summary = useQuery({ ...summaryOptions(client), enabled: canManage });
  return (
    <SettingsFrame title={migrationText('pageTitle')} lead={migrationText('lead')}>
      {canManage ? null : (
        <Banner variant="inline" tone="info" title={migrationText('ownerOnly')} />
      )}
      {!canManage ? null : summary.isPending ? (
        <div aria-busy="true" className="flex flex-col gap-4">
          <SkeletonStatus>{migrationText('loading')}</SkeletonStatus>
          <Skeleton shape="block" />
        </div>
      ) : summary.isError || summary.data === undefined ? (
        <Banner
          tone="critical"
          title={migrationText('loadFailed')}
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void summary.refetch();
              }}
            >
              {migrationText('retry')}
            </Button>
          }
        >
          {migrationText('loadFailedText')}
        </Banner>
      ) : (
        <>
          <NumbersPanel sequences={summary.data.sequences} />
          <CsvImportPanel kind="contacts" />
          <CsvImportPanel kind="products" />
          <LegacyPanel />
          <SummaryPanel summary={summary.data} />
        </>
      )}
    </SettingsFrame>
  );
}
