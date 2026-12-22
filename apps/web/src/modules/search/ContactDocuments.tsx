// The documents of a contact: its invoices, corrections and receipts, newest first. They come
// from the lists of the owning modules (filter `contactId`); nothing is copied or cached here.
import type { InvoiceListItem, ReceiptListItem } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useMemo } from 'react';
import { useApiClient } from '../../api/index.ts';
import {
  Amount,
  DataTable,
  EmptyState,
  formatDate,
  Skeleton,
  StatusBadge,
  type DataTableColumn,
  type Status,
} from '../../ui/index.ts';
import { contactInvoicesOptions, contactReceiptsOptions } from './api.ts';
import { searchText } from './search.messages.ts';

type Row = {
  readonly id: string;
  readonly kind: 'invoice' | 'correction' | 'receipt';
  readonly number: string | null;
  readonly date: string | null;
  readonly grossCents: number;
  readonly status: Status;
  readonly sortKey: string;
};

const statusOf = (item: { status: InvoiceListItem['status']; isOverdue: boolean }): Status => {
  if (item.isOverdue) return 'overdue';
  switch (item.status) {
    case 'draft':
      return 'draft';
    case 'open':
      return 'open';
    case 'partially_paid':
      return 'partiallyPaid';
    case 'paid':
      return 'paid';
    case 'cancelled':
      return 'cancelled';
  }
};

const invoiceRow = (item: InvoiceListItem): Row => ({
  id: item.id,
  kind: item.kind,
  number: item.number,
  date: item.invoiceDate,
  grossCents: item.grossCents,
  status: statusOf(item),
  sortKey: item.invoiceDate ?? item.updatedAt,
});

const receiptRow = (item: ReceiptListItem): Row => ({
  id: item.id,
  kind: 'receipt',
  number: item.number,
  date: item.receiptDate,
  grossCents: item.grossCents,
  status: statusOf(item),
  sortKey: item.receiptDate ?? item.createdAt,
});

const KIND_WORD: Record<Row['kind'], string> = {
  invoice: searchText('kindInvoice'),
  correction: searchText('kindCorrection'),
  receipt: searchText('kindReceipt'),
};

function DocumentLink({ row }: { row: Row }) {
  const label = `${KIND_WORD[row.kind]} ${row.number ?? searchText('noNumber')}`;
  if (row.kind === 'receipt') {
    return (
      <Link to="/receipts/$receiptId" params={{ receiptId: row.id }}>
        {label}
      </Link>
    );
  }
  if (row.kind === 'invoice') {
    return (
      <Link to="/invoices/$invoiceId" params={{ invoiceId: row.id }}>
        {label}
      </Link>
    );
  }
  return (
    <Link to="/corrections/$correctionId" params={{ correctionId: row.id }}>
      {label}
    </Link>
  );
}

const COLUMNS: readonly DataTableColumn<Row>[] = [
  {
    key: 'number',
    header: searchText('colNumber'),
    cell: (row) => <DocumentLink row={row} />,
    nowrap: true,
    stack: 'lead',
  },
  {
    key: 'date',
    header: searchText('colDate'),
    cell: (row) => (row.date ? formatDate(row.date) : '–'),
    nowrap: true,
    stack: 'meta',
  },
  {
    key: 'amount',
    header: searchText('colAmount'),
    cell: (row) => <Amount value={row.grossCents} />,
    align: 'end',
    nowrap: true,
    stack: 'amount',
  },
  {
    key: 'status',
    header: searchText('colStatus'),
    cell: (row) => <StatusBadge status={row.status} />,
    stack: 'foot',
  },
];

export type ContactDocumentsProps = {
  contactId: string;
  /** Shown when the contact has no document yet. */
  empty: { title: string; description: string };
};

export function ContactDocuments({ contactId, empty }: ContactDocumentsProps) {
  const client = useApiClient();
  const invoices = useQuery(contactInvoicesOptions(client, contactId));
  const receipts = useQuery(contactReceiptsOptions(client, contactId));
  const rows = useMemo(
    () =>
      [
        ...(invoices.data?.items ?? []).map(invoiceRow),
        ...(receipts.data?.items ?? []).map(receiptRow),
      ].sort((a, b) => b.sortKey.localeCompare(a.sortKey)),
    [invoices.data, receipts.data],
  );
  if (invoices.isPending || receipts.isPending) return <Skeleton width="80%" />;
  if (invoices.isError || receipts.isError) {
    return <EmptyState size="inline" kind="error" title={searchText('documentsLoadError')} />;
  }
  if (rows.length === 0) {
    return (
      <EmptyState
        size="inline"
        kind="first-run"
        title={empty.title}
        description={empty.description}
      />
    );
  }
  return (
    <DataTable
      label={searchText('documentsLabel')}
      columns={COLUMNS}
      data={rows}
      getRowId={(row) => row.id}
      density="compact"
    />
  );
}
