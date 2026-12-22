// The register of fixed assets of a year (RCP-16, R-AFA-01 … R-AFA-03): one row per asset with
// book value on 1 January, addition, depreciation, disposal and book value on 31 December, the
// totals, the PDF and – while the year is open – what is still to book, with "Jetzt buchen".
import type { AssetRegisterRow } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Download } from 'lucide-react';
import type { MouseEvent } from 'react';
import { useApiClient, useCan } from '../../api/index.ts';
import {
  Banner,
  Button,
  DataTable,
  DataTableLead,
  DataTableStack,
  DataTableSub,
  ListPage,
  PageHeader,
  PageHeaderAside,
  Select,
  formatDate,
  formatMoney,
  toast,
  useNarrowViewport,
  type DataTableColumn,
} from '../../ui/index.ts';
import { errorText, registerOptions, registerPdfPath, useBookDepreciation } from './api.ts';
import { assetText } from './assets.messages.ts';

const FIRST_YEAR = 2020;

function readYear(raw: Record<string, unknown>): number {
  const value = typeof raw['year'] === 'string' ? Number(raw['year']) : raw['year'];
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= FIRST_YEAR &&
    value <= 2100
    ? value
    : new Date().getFullYear();
}

export function YearSelect({
  value,
  onChange,
}: {
  readonly value: number;
  readonly onChange: (year: number) => void;
}) {
  const last = Math.max(new Date().getFullYear(), value);
  const years = Array.from({ length: last - FIRST_YEAR + 1 }, (_, index) => last - index);
  return (
    <Select
      size="sm"
      aria-label={assetText('yearLabel')}
      options={years.map((year) => ({ value: String(year), label: String(year) }))}
      value={String(value)}
      onValueChange={(next) => {
        onChange(Number(next));
      }}
    />
  );
}

function columns(): DataTableColumn<AssetRegisterRow>[] {
  return [
    {
      key: 'name',
      header: assetText('colName'),
      cell: (row) => (
        <>
          <DataTableLead primary>{row.name}</DataTableLead>
          <DataTableSub>
            {row.disposedOn
              ? assetText('disposedOn', { date: formatDate(row.disposedOn) })
              : (row.categoryName ?? '')}
          </DataTableSub>
        </>
      ),
      wrap: 'anywhere',
      stack: 'lead',
      footer: assetText('total'),
      footerRowHeader: true,
    },
    {
      key: 'acquired',
      header: assetText('colAcquired'),
      cell: (row) => formatDate(row.acquiredOn),
      nowrap: true,
      stack: 'meta',
    },
    {
      key: 'start',
      header: assetText('colStart'),
      cell: (row) => formatMoney(row.bookValueStartCents),
      align: 'end',
      nowrap: true,
      stack: false,
    },
    {
      key: 'addition',
      header: assetText('colAddition'),
      cell: (row) => formatMoney(row.additionCents),
      align: 'end',
      nowrap: true,
      stack: false,
    },
    {
      key: 'depreciation',
      header: assetText('colDepreciation'),
      cell: (row) => formatMoney(row.depreciationCents),
      align: 'end',
      nowrap: true,
      stack: false,
    },
    {
      key: 'disposal',
      header: assetText('colDisposal'),
      cell: (row) => formatMoney(row.disposalBookValueCents),
      align: 'end',
      nowrap: true,
      stack: false,
    },
    {
      key: 'end',
      header: assetText('colEnd'),
      cell: (row) => formatMoney(row.bookValueEndCents),
      align: 'end',
      nowrap: true,
      stack: 'amount',
    },
  ];
}

export function AssetsPage() {
  const client = useApiClient();
  const navigate = useNavigate();
  const canWrite = useCan('write');
  const year = readYear(useSearch({ strict: false }));
  const register = useQuery(registerOptions(client, year));
  const book = useBookDepreciation();
  const data = register.data;
  // Under 768 px the register is a list (one entry per asset, the book value on 31 December), not
  // a table that has to be scrolled sideways; the other columns are on the page of the asset.
  const narrow = useNarrowViewport();

  const withTotals = columns().map((column) => {
    if (!data) return column;
    const totals = data.totals;
    const footer: Record<string, number> = {
      start: totals.bookValueStartCents,
      addition: totals.additionCents,
      depreciation: totals.depreciationCents,
      disposal: totals.disposalBookValueCents,
      end: totals.bookValueEndCents,
    };
    const sum = footer[column.key];
    return sum === undefined ? column : { ...column, footer: formatMoney(sum) };
  });

  // The list form uses plain links; a plain click stays inside the app.
  const openLink = (event: MouseEvent<HTMLUListElement>) => {
    const link = event.target instanceof Element ? event.target.closest('a') : null;
    const href = link?.getAttribute('href');
    if (!href || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    void navigate({ to: href });
  };

  const bookNow = async () => {
    try {
      const result = await book.mutateAsync(year);
      toast({
        tone: 'positive',
        title:
          result.bookings === 0
            ? assetText('nothingToBook')
            : assetText('bookedToast', { count: result.bookings }),
      });
    } catch (error) {
      toast({ tone: 'critical', title: errorText(error) });
    }
  };

  const header = (
    <PageHeader
      title={assetText('listTitleYear', { year })}
      subtitle={assetText('listSubtitle')}
      aside={
        data && data.rows.length > 0 ? (
          <PageHeaderAside
            actions={
              <Button variant="secondary" icon={Download} asChild>
                <a href={registerPdfPath(client, year)} download>
                  {assetText('pdf')}
                </a>
              </Button>
            }
          />
        ) : undefined
      }
    />
  );
  const filters = (
    <YearSelect
      value={year}
      onChange={(next) => {
        void navigate({ to: '.', search: { year: next }, replace: true });
      }}
    />
  );

  const banner = data?.locked ? (
    <Banner tone="locked" title={assetText('lockedTitle', { year })} />
  ) : data && data.pending.assetCount > 0 ? (
    <Banner
      tone="warning"
      title={assetText('pendingTitle', {
        count: data.pending.assetCount,
        year,
        amount: formatMoney(data.pending.amountCents),
      })}
      action={
        canWrite ? (
          <Button
            variant="secondary"
            size="sm"
            loading={book.isPending}
            onClick={() => {
              void bookNow();
            }}
          >
            {assetText('bookNow')}
          </Button>
        ) : undefined
      }
    >
      {assetText('pendingText')}
    </Banner>
  ) : null;

  return (
    <ListPage
      header={header}
      filters={filters}
      table={
        <div className="flex flex-col gap-4">
          {banner}
          {narrow && data && data.rows.length > 0 ? (
            <div className="flex flex-col gap-3">
              <p className="text-meta m-0 text-muted">{assetText('stackNote')}</p>
              <DataTableStack
                label={assetText('registerLabel')}
                columns={withTotals}
                data={data.rows}
                getRowId={(row) => row.assetId}
                rowHref={(row) => `/assets/${row.assetId}`}
                onClick={openLink}
              />
              <p className="text-body-strong m-0 flex justify-between border-t-hairline border-line-total pt-3">
                <span>{assetText('total')}</span>
                <span>{formatMoney(data.totals.bookValueEndCents)}</span>
              </p>
            </div>
          ) : (
            <DataTable
              label={assetText('registerLabel')}
              columns={withTotals}
              data={data?.rows ?? []}
              getRowId={(row) => row.assetId}
              onRowOpen={(row) => {
                void navigate({ to: '/assets/$assetId', params: { assetId: row.assetId } });
              }}
              state={
                register.isPending
                  ? { kind: 'loading', what: assetText('loadingWhat') }
                  : register.isError
                    ? {
                        kind: 'error',
                        title: assetText('loadFailed'),
                        onRetry: () => {
                          void register.refetch();
                        },
                      }
                    : data && data.rows.length === 0
                      ? {
                          kind: 'empty',
                          title: assetText('emptyTitle'),
                          description: assetText('emptyText'),
                        }
                      : { kind: 'ready' }
              }
            />
          )}
        </div>
      }
    />
  );
}
