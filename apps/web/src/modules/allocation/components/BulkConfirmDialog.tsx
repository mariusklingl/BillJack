// Confirming the sure matches at once (ALC-07, SCR-42 "Sammelaktion"): a review of what will be
// booked, each row can be left out, one button confirms. Rows the server skips (the line or the
// document changed meanwhile) stay in the queue and are listed with the reason.
import type { ConfirmSuggestionsResponse, Transaction } from '@billjack/contracts';
import { useState } from 'react';
import {
  Amount,
  Banner,
  DataTable,
  Dialog,
  DialogContent,
  DialogFooter,
  formatDate,
  toast,
  type DataTableColumn,
} from '../../../ui/index.ts';
import { allocationText, SKIP_TEXT } from '../allocation.messages.ts';
import { useConfirmSuggestions } from '../api.ts';
import { allocationNotice, type AllocationNotice } from '../errors.ts';

export type BulkRow = {
  /** The suggestion ID. */
  readonly id: string;
  readonly line: Transaction;
  /** "RE-2046" – the document the suggestion settles. */
  readonly document: string;
  readonly amountCents: number;
};

export type BulkConfirmDialogProps = {
  readonly rows: readonly BulkRow[];
  /** The documents are still being looked up. */
  readonly loading?: boolean;
  readonly onClose: () => void;
  readonly onDone: () => void;
};

const getRowId = (row: BulkRow) => row.id;

export function BulkConfirmDialog({
  rows,
  loading = false,
  onClose,
  onDone,
}: BulkConfirmDialogProps) {
  const confirm = useConfirmSuggestions();
  const [chosen, setChosen] = useState<string[]>(() => rows.map((row) => row.id));
  const [notice, setNotice] = useState<AllocationNotice | null>(null);
  const [skipped, setSkipped] = useState<ConfirmSuggestionsResponse['skipped'] | null>(null);
  const [confirmed, setConfirmed] = useState(0);

  const picked = rows.filter((row) => chosen.includes(row.id));
  const sum = picked.reduce((total, row) => total + row.amountCents, 0);
  const rowOf = new Map(rows.map((row) => [row.id, row]));

  const columns: readonly DataTableColumn<BulkRow>[] = [
    {
      key: 'date',
      header: allocationText('bulkColDate'),
      cell: (row) => formatDate(row.line.bookingDate),
      nowrap: true,
    },
    {
      key: 'line',
      header: allocationText('bulkColLine'),
      cell: (row) => row.line.counterpartyName ?? allocationText('panelNoName'),
      wrap: 'anywhere',
    },
    {
      key: 'document',
      header: allocationText('bulkColDocument'),
      cell: (row) => row.document,
      nowrap: true,
    },
    {
      key: 'amount',
      header: allocationText('bulkColAmount'),
      cell: (row) => <Amount value={row.amountCents} sign="none" />,
      align: 'end',
      nowrap: true,
      footer: <Amount value={sum} sign="none" />,
    },
  ];

  const run = async () => {
    setNotice(null);
    if (picked.length === 0 || confirm.isPending) return;
    try {
      const result = await confirm.mutateAsync(picked.map((row) => row.id));
      const done = new Set(result.allocations.map((allocation) => allocation.suggestionId)).size;
      if (result.skipped.length === 0) {
        toast({ tone: 'positive', title: allocationText('bulkDone', { count: done }) });
        onDone();
        return;
      }
      setConfirmed(done);
      setSkipped(result.skipped);
    } catch (error) {
      setNotice(allocationNotice(error));
    }
  };

  return (
    <Dialog
      variant="form"
      open
      onOpenChange={(open) => {
        if (!open && !confirm.isPending) (skipped ? onDone : onClose)();
      }}
    >
      <DialogContent
        busy={confirm.isPending}
        title={
          skipped
            ? confirmed > 0
              ? allocationText('bulkDone', { count: confirmed })
              : allocationText('bulkSkippedTitle', { count: skipped.length })
            : allocationText(rows.length === 1 ? 'bulkTitleOne' : 'bulkTitle', {
                count: rows.length,
              })
        }
        {...(skipped ? {} : { description: allocationText('bulkDescription') })}
        footer={
          skipped ? (
            <DialogFooter confirm={{ label: allocationText('close'), onClick: onDone }} />
          ) : (
            <DialogFooter
              note={allocationText('bulkChosen', { chosen: picked.length, total: rows.length })}
              confirm={{
                label: allocationText(picked.length === 1 ? 'bulkConfirmOne' : 'bulkConfirm', {
                  count: picked.length,
                }),
                shortcut: '⌘↵',
                loading: confirm.isPending,
                disabled: picked.length === 0 || loading,
                onClick: () => {
                  void run();
                },
              }}
            />
          )
        }
      >
        <div className="flex flex-col gap-4">
          {notice ? (
            <Banner variant="inline" tone="critical" title={notice.title}>
              {notice.text}
            </Banner>
          ) : null}
          {skipped ? (
            <div className="flex flex-col gap-3">
              <Banner
                variant="inline"
                tone="warning"
                title={allocationText('bulkSkippedTitle', { count: skipped.length })}
              />
              <ul className="m-0 list-none p-0">
                {skipped.map((one) => (
                  <li key={one.suggestionId}>
                    {rowOf.get(one.suggestionId)?.line.counterpartyName ??
                      allocationText('panelNoName')}
                    : {allocationText(SKIP_TEXT[one.reason])}
                  </li>
                ))}
              </ul>
              <p className="m-0 text-muted">{allocationText('bulkSkippedText')}</p>
            </div>
          ) : rows.length === 0 ? (
            <p className="m-0">{allocationText('bulkEmpty')}</p>
          ) : (
            <>
              <DataTable
                label={allocationText('bulkReview')}
                density="compact"
                columns={columns}
                data={rows}
                getRowId={getRowId}
                state={
                  loading
                    ? { kind: 'loading', what: allocationText('candidatesPlural') }
                    : { kind: 'ready' }
                }
                selection={{
                  mode: 'multiple',
                  selectedIds: chosen,
                  onChange: setChosen,
                  rowLabel: (row) =>
                    allocationText('bulkRowLabel', {
                      name: row.line.counterpartyName ?? allocationText('panelNoName'),
                    }),
                }}
              />
              <p className="text-meta m-0 text-muted">{allocationText('bulkWhatText')}</p>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
