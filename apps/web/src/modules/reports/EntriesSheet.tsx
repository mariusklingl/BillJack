// The drill-down of an EÜR line: every booking with its day, counterparty, document and
// category; the sum under the double line equals the line (R-EUR-01).
import type { EuerEntryView } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useMemo } from 'react';
import { useApiClient } from '../../api/index.ts';
import {
  Amount,
  Badge,
  DataTable,
  DataTableLead,
  DataTableSub,
  EmptyState,
  Sheet,
  SheetContent,
  formatDate,
  formatMoney,
  type DataTableColumn,
} from '../../ui/index.ts';
import { entriesOptions, type PeriodSearch } from './api.ts';
import { reportText } from './reports.messages.ts';

export type OpenLine = { readonly lineNo: number | null; readonly label: string };

const ORIGIN = {
  invoice: 'originInvoice',
  correction: 'originCorrection',
  receipt: 'originReceipt',
  direct: 'originDirect',
  non_cash: 'originNonCash',
} as const satisfies Record<EuerEntryView['origin'], string>;

const getRowId = (row: EuerEntryView) => row.bookingId;

function DocumentLink({ entry }: { readonly entry: EuerEntryView }) {
  const document = entry.document;
  if (!document) return <>{reportText(ORIGIN[entry.origin])}</>;
  const label = document.number ?? reportText(ORIGIN[entry.origin]);
  return document.type === 'invoice' ? (
    <Link to="/invoices/$invoiceId" params={{ invoiceId: document.id }}>
      {label}
    </Link>
  ) : (
    <Link to="/receipts/$receiptId" params={{ receiptId: document.id }}>
      {label}
    </Link>
  );
}

export function EntriesSheet({
  period,
  line,
  onClose,
}: {
  readonly period: PeriodSearch;
  readonly line: OpenLine;
  readonly onClose: () => void;
}) {
  const client = useApiClient();
  const query = useQuery(entriesOptions(client, period, line.lineNo));
  const items = useMemo(() => query.data?.items ?? [], [query.data]);
  const total = query.data?.valueCents ?? 0;

  const columns = useMemo<readonly DataTableColumn<EuerEntryView>[]>(
    () => [
      {
        key: 'date',
        header: reportText('colDate'),
        cell: (row) => (
          <>
            <DataTableLead>{formatDate(row.recognizedOn)}</DataTableLead>
            {row.tenDayRule ? (
              <DataTableSub>
                <Badge>{reportText('tenDayRule')}</Badge>
              </DataTableSub>
            ) : null}
          </>
        ),
        nowrap: true,
        stack: 'meta',
        footer: reportText('entriesSumLabel'),
        footerRowHeader: true,
      },
      {
        key: 'counterparty',
        header: reportText('colCounterparty'),
        cell: (row) => (
          <>
            <DataTableLead primary>{row.counterpartyName ?? '–'}</DataTableLead>
            <DataTableSub>{row.categoryName ?? ''}</DataTableSub>
          </>
        ),
        wrap: 'anywhere',
        stack: 'lead',
      },
      {
        key: 'document',
        header: reportText('colDocument'),
        cell: (row) => <DocumentLink entry={row} />,
        nowrap: true,
        stack: 'foot',
      },
      {
        key: 'amount',
        header: reportText('colAmount'),
        cell: (row) => <Amount value={row.valueCents} />,
        align: 'end',
        nowrap: true,
        stack: 'amount',
        footer: <Amount value={total} weight="total" />,
      },
    ],
    [total],
  );

  const title =
    line.lineNo === null
      ? line.label
      : reportText('entriesTitle', { line: line.lineNo, label: line.label });

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent title={title} meta={query.data ? formatMoney(total) : undefined}>
        {query.isError ? (
          <EmptyState kind="error" title={reportText('entriesError')} />
        ) : query.isSuccess && items.length === 0 ? (
          <p className="m-0 text-muted">{reportText('entriesEmpty')}</p>
        ) : (
          <DataTable
            label={reportText('entriesLabel')}
            columns={columns}
            data={items}
            getRowId={getRowId}
            density="compact"
            state={
              query.isPending
                ? { kind: 'loading', what: reportText('entriesLoading') }
                : { kind: 'ready' }
            }
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
