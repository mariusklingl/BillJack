// Einstellungen › Export (SET-12): the full export (owner), the export of one
// year for the tax adviser, and the list of the archives with their state. A job is built in the
// background; the list asks again while one is queued or running. The archive is fetched once,
// through an address that is made for this session.
import type { ExportJob } from '@billjack/contracts';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { Download, FileArchive } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useApiClient, useCan, isApiError } from '../../api/index.ts';
import {
  Badge,
  Banner,
  Button,
  DataTable,
  FormField,
  FormSection,
  Select,
  Skeleton,
  SkeletonStatus,
  formatDate,
  toast,
  type DataTableColumn,
} from '../../ui/index.ts';
import { SettingsFrame } from '../settings/public.ts';
import { jobsOptions, useDownload, useStartFull, useStartTaxYear } from './api.ts';
import { exportText } from './export.messages.ts';

const YEARS_SHOWN = 8;

export function ExportPage() {
  const client = useApiClient();
  const jobs = useQuery(jobsOptions(client));
  const canManage = useCan('manage');
  return (
    <SettingsFrame title={exportText('pageTitle')} lead={exportText('lead')}>
      <FullExport canManage={canManage} />
      <YearExport />
      <Boundary query={jobs}>{(data) => <Jobs jobs={data.items} />}</Boundary>
    </SettingsFrame>
  );
}

function Boundary<Data>({
  query,
  children,
}: {
  query: Pick<UseQueryResult<Data>, 'data' | 'isPending' | 'isError' | 'refetch'>;
  children: (data: Data) => ReactNode;
}) {
  if (query.isPending) {
    return (
      <div aria-busy="true" className="flex flex-col gap-4">
        <SkeletonStatus>{exportText('loading')}</SkeletonStatus>
        <Skeleton shape="block" />
      </div>
    );
  }
  if (query.isError || query.data === undefined) {
    return (
      <Banner
        tone="critical"
        title={exportText('loadFailed')}
        action={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void query.refetch();
            }}
          >
            {exportText('retry')}
          </Button>
        }
      >
        {exportText('loadFailedText')}
      </Banner>
    );
  }
  return <>{children(query.data)}</>;
}

/** What to say when starting did not work: a job runs already, or something else went wrong. */
function startFailed(error: unknown) {
  if (isApiError(error) && error.code === 'EXPORT_ALREADY_RUNNING') {
    toast({
      tone: 'info',
      title: exportText('running'),
      description: exportText('runningText'),
    });
    return;
  }
  toast({
    tone: 'critical',
    title: exportText('startFailed'),
    description: exportText('startFailedText'),
  });
}

const started = () => {
  toast({
    tone: 'positive',
    title: exportText('started'),
    description: exportText('startedText'),
  });
};

function FullExport({ canManage }: { canManage: boolean }) {
  const start = useStartFull();
  return (
    <FormSection
      variant="settings"
      title={exportText('fullTitle')}
      description={exportText('fullDescription')}
      footer={
        canManage ? (
          <Button
            variant="primary"
            icon={FileArchive}
            loading={start.isPending}
            onClick={() => {
              start.mutate(undefined, { onSuccess: started, onError: startFailed });
            }}
          >
            {exportText('fullStart')}
          </Button>
        ) : undefined
      }
    >
      {canManage ? null : (
        <Banner variant="inline" tone="info" title={exportText('fullOwnerOnly')} />
      )}
    </FormSection>
  );
}

function YearExport() {
  const start = useStartTaxYear();
  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: YEARS_SHOWN }, (_, index) => thisYear - index);
  const [year, setYear] = useState(String(thisYear - 1));
  return (
    <FormSection
      variant="settings"
      title={exportText('yearTitle')}
      description={exportText('yearDescription')}
      columns="2"
      footer={
        <Button
          variant="primary"
          icon={FileArchive}
          loading={start.isPending}
          onClick={() => {
            start.mutate(Number(year), { onSuccess: started, onError: startFailed });
          }}
        >
          {exportText('yearStart')}
        </Button>
      }
    >
      <FormField label={exportText('yearLabel')}>
        <Select
          value={year}
          options={years.map((value) => ({ value: String(value), label: String(value) }))}
          onValueChange={setYear}
        />
      </FormField>
    </FormSection>
  );
}

const sizeText = (bytes: number): string =>
  bytes < 1_000_000
    ? `${String(Math.max(1, Math.round(bytes / 1000)))} KB`
    : `${(bytes / 1_000_000).toFixed(1).replace('.', ',')} MB`;

function stateOf(
  job: ExportJob,
  now: number,
): { tone: 'neutral' | 'positive' | 'critical' | 'muted'; text: string } {
  if (job.status === 'queued') return { tone: 'neutral', text: exportText('stateQueued') };
  if (job.status === 'running') return { tone: 'neutral', text: exportText('stateRunning') };
  if (job.status === 'failed') return { tone: 'critical', text: exportText('stateFailed') };
  if (job.downloadedAt !== null) return { tone: 'muted', text: exportText('downloaded') };
  if (job.expiresAt !== null && Date.parse(job.expiresAt) <= now) {
    return { tone: 'muted', text: exportText('expired') };
  }
  return { tone: 'positive', text: exportText('stateDone') };
}

function Jobs({ jobs }: { jobs: readonly ExportJob[] }) {
  const download = useDownload();
  const [now] = useState(() => Date.now());
  const columns = useMemo<DataTableColumn<ExportJob>[]>(
    () => [
      {
        key: 'kind',
        header: exportText('colKind'),
        cell: (job) => (
          <span className="font-semibold">
            {job.kind === 'full'
              ? exportText('kindFull')
              : exportText('kindYear', { year: String(job.year) })}
          </span>
        ),
        // Fixed wording, two words at most: it keeps its line and the table scrolls on a phone.
        nowrap: true,
      },
      {
        key: 'requested',
        header: exportText('colRequested'),
        cell: (job) => formatDate(job.createdAt.slice(0, 10)),
        nowrap: true,
      },
      {
        key: 'state',
        header: exportText('colState'),
        cell: (job) => {
          const state = stateOf(job, now);
          return (
            <div className="flex flex-col gap-0.5">
              <Badge tone={state.tone} variant="plain">
                {state.text}
              </Badge>
              {job.failure === null ? null : (
                <span className="text-meta text-muted">
                  {job.failure === 'too_large'
                    ? exportText('failedTooLarge')
                    : exportText('failedBuild')}
                </span>
              )}
            </div>
          );
        },
      },
      {
        key: 'size',
        header: exportText('colSize'),
        cell: (job) => (job.sizeBytes === null ? '–' : sizeText(job.sizeBytes)),
        align: 'end',
        nowrap: true,
      },
      {
        key: 'download',
        header: '',
        cell: (job) =>
          job.status === 'done' &&
          job.downloadedAt === null &&
          stateOf(job, now).tone === 'positive' ? (
            <Button
              variant="secondary"
              size="sm"
              icon={Download}
              loading={download.isPending && download.variables?.id === job.id}
              onClick={() => {
                download.mutate(job, {
                  onError: () => {
                    toast({
                      tone: 'critical',
                      title: exportText('downloadFailed'),
                      description: exportText('downloadFailedText'),
                    });
                  },
                });
              }}
            >
              {exportText('download')}
            </Button>
          ) : null,
        align: 'end',
        nowrap: true,
      },
    ],
    [download, now],
  );
  return (
    <section aria-labelledby="export-jobs" className="flex flex-col gap-4">
      <h2 id="export-jobs" className="text-section m-0">
        {exportText('jobsTitle')}
      </h2>
      <p className="m-0 text-body text-muted">{exportText('downloadHint')}</p>
      <DataTable
        label={exportText('jobsLabel')}
        columns={columns}
        data={jobs}
        getRowId={(job) => job.id}
        density="compact"
        state={
          jobs.length === 0
            ? {
                kind: 'empty',
                title: exportText('jobsEmpty'),
                description: exportText('jobsEmptyText'),
              }
            : { kind: 'ready' }
        }
      />
    </section>
  );
}
