// The search on the right of the workbench (ALC-02/03): open invoices and receipts that can take
// money from this bank line, filtered by words, in two tabs. A person ticks one or several; the
// panel opens the allocate dialog with them.
import type { MatchCandidate, Transaction } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useEffect, useMemo, useState, type RefObject } from 'react';
import { useApiClient } from '../../../api/index.ts';
import {
  Amount,
  Banner,
  Button,
  DataTable,
  DataTableLead,
  DataTableSub,
  EmptyState,
  formatDate,
  Input,
  Tabs,
  type DataTableColumn,
} from '../../../ui/index.ts';
import { allocationText } from '../allocation.messages.ts';
import { candidatesOptions } from '../api.ts';
import { signalText } from '../signals.ts';

export type CandidateListProps = {
  readonly line: Transaction;
  readonly selected: readonly string[];
  readonly onSelectedChange: (ids: string[]) => void;
  /** The `/` shortcut focuses this field. */
  readonly searchRef: RefObject<HTMLInputElement | null>;
  /** Without write permission the list is for reading only. */
  readonly selectable: boolean;
  /** Reports what the search has shown. */
  readonly onSeen: (items: readonly MatchCandidate[]) => void;
};

const getRowId = (row: MatchCandidate) => row.id;

function hintOf(candidate: MatchCandidate): string {
  const best = [...candidate.reasons].sort((a, b) => b.points - a.points)[0];
  if (best) return signalText(best.code);
  if (candidate.kind === 'refund') return allocationText('candRefundHint');
  return candidate.dueDate
    ? allocationText('candDue', { date: formatDate(candidate.dueDate) })
    : '';
}

export function CandidateList({
  line,
  selected,
  onSelectedChange,
  searchRef,
  selectable,
  onSeen,
}: CandidateListProps) {
  const client = useApiClient();
  const [draft, setDraft] = useState('');
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'invoice' | 'receipt'>(
    line.amountCents > 0 ? 'invoice' : 'receipt',
  );
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQ(draft.trim());
    }, 250);
    return () => {
      window.clearTimeout(timer);
    };
  }, [draft]);

  const query = useQuery(candidatesOptions(client, line.id, q));
  const items = useMemo(() => query.data?.items ?? [], [query.data]);
  useEffect(() => {
    onSeen(items);
  }, [items, onSeen]);
  const invoices = items.filter((item) => item.type === 'invoice');
  const receipts = items.filter((item) => item.type === 'receipt');
  const shown = tab === 'invoice' ? invoices : receipts;

  const columns = useMemo<readonly DataTableColumn<MatchCandidate>[]>(
    () => [
      {
        key: 'document',
        header: allocationText('candColDocument'),
        cell: (row) => (
          <>
            <DataTableLead primary>
              {row.isCorrection
                ? allocationText('candCorrection', { number: row.number ?? '' })
                : (row.number ?? allocationText('candNoNumber'))}
            </DataTableLead>
            <DataTableSub>{row.counterpartyName ?? ''}</DataTableSub>
          </>
        ),
        wrap: 'anywhere',
        stack: 'lead',
      },
      {
        key: 'hint',
        header: allocationText('candColStatus'),
        cell: (row) => hintOf(row),
        stack: 'meta',
      },
      {
        key: 'open',
        header: allocationText('candColOpen'),
        cell: (row) => <Amount value={row.openCents} sign="none" />,
        align: 'end',
        nowrap: true,
        stack: 'amount',
      },
    ],
    [],
  );

  return (
    <section aria-label={allocationText('candidatesTitle')} className="flex flex-col gap-3">
      <Input
        ref={searchRef}
        type="search"
        icon={Search}
        aria-label={allocationText('candidatesSearchLabel')}
        placeholder={allocationText('candidatesSearchPlaceholder')}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
      />
      <Tabs
        aria-label={allocationText('candidatesTabs')}
        value={tab}
        onValueChange={(value) => {
          setTab(value === 'receipt' ? 'receipt' : 'invoice');
        }}
        items={[
          { value: 'invoice', label: allocationText('tabInvoices'), count: invoices.length },
          { value: 'receipt', label: allocationText('tabReceipts'), count: receipts.length },
        ]}
      />
      {query.isError ? (
        <Banner variant="inline" tone="critical" title={allocationText('candLoadError')}>
          <Button
            variant="link"
            onClick={() => {
              void query.refetch();
            }}
          >
            {allocationText('retry')}
          </Button>
        </Banner>
      ) : query.isSuccess && shown.length === 0 ? (
        <EmptyState
          size="inline"
          kind={q === '' ? 'done' : 'no-results'}
          title={allocationText(q === '' ? 'candNoneTitle' : 'candNoHitsTitle')}
          description={allocationText(q === '' ? 'candNoneText' : 'candNoHitsText')}
        />
      ) : (
        <DataTable
          label={allocationText('candidatesLabel')}
          density="compact"
          columns={columns}
          data={shown}
          getRowId={getRowId}
          state={
            query.isPending
              ? { kind: 'loading', what: allocationText('candidatesPlural'), rows: 3 }
              : { kind: 'ready' }
          }
          {...(selectable
            ? {
                selection: {
                  mode: 'multiple' as const,
                  selectedIds: selected,
                  onChange: onSelectedChange,
                  rowLabel: (row: MatchCandidate) =>
                    allocationText('candRowLabel', {
                      number: row.number ?? allocationText('candNoNumber'),
                    }),
                },
              }
            : {})}
        />
      )}
    </section>
  );
}
