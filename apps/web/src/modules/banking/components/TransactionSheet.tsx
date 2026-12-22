// One movement in a sheet: the figures, the line as the bank delivered it, a free note and the
// one reversible action (ignore). The movement itself never changes (R-GOBD-04).
import type { IgnoreTransactionRequest, PaymentAccount } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { apiErrorNotice } from '../../../forms/index.ts';
import { isApiError, useApiClient, useCan } from '../../../api/index.ts';
import { AllocationCard } from '../../allocation/public.ts';
import {
  Amount,
  Banner,
  Button,
  EmptyState,
  formatDate,
  FormField,
  Input,
  KeyValueList,
  Sheet,
  SheetContent,
  SheetSection,
  Skeleton,
  toast,
  type KeyValueItem,
} from '../../../ui/index.ts';
import { transactionOptions, useChangeNote, useIgnoreTransaction } from '../api.ts';
import { bankText, TYPE_TEXT } from '../bank.messages.ts';
import { IgnoreDialog, ignoreReasonText } from './IgnoreDialog.tsx';
import { StateBadge } from './StateBadge.tsx';

export type TransactionSheetProps = {
  id: string;
  accounts: readonly PaymentAccount[];
  onClose: () => void;
};

export function TransactionSheet({ id, accounts, onClose }: TransactionSheetProps) {
  const client = useApiClient();
  const canWrite = useCan('write');
  const query = useQuery(transactionOptions(client, id));
  const row = query.data;
  const account = accounts.find((item) => item.id === row?.accountId);
  const note = useChangeNote(id);
  const ignore = useIgnoreTransaction(id);
  const [draft, setDraft] = useState<string | null>(null);
  const noteText = draft ?? row?.note ?? '';
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [askProblem, setAskProblem] = useState<string | null>(null);

  const saveNote = async () => {
    setProblem(null);
    try {
      await note.mutateAsync(noteText.trim() === '' ? null : noteText.trim());
      setDraft(null);
      toast({ tone: 'positive', title: bankText('noteSaved') });
    } catch (error) {
      setProblem(apiErrorNotice(error).title);
    }
  };

  const toggleIgnore = async (request: IgnoreTransactionRequest | null) => {
    setProblem(null);
    setAskProblem(null);
    try {
      await ignore.mutateAsync(request);
      setAsking(false);
      toast({ tone: 'positive', title: bankText(request ? 'ignored' : 'unignored') });
    } catch (error) {
      const text =
        isApiError(error) && error.code === 'BANK_TRANSACTION_ALLOCATED'
          ? bankText('ignoreBlocked')
          : apiErrorNotice(error).title;
      if (request) setAskProblem(text);
      else setProblem(text);
    }
  };

  const facts: KeyValueItem[] = row
    ? [
        {
          label: bankText('factAmount'),
          value: (
            <Amount
              value={row.amountCents}
              sign="always"
              size="strong"
              {...(row.original
                ? { original: { value: row.original.amountCents, currency: row.original.currency } }
                : {})}
            />
          ),
        },
        { label: bankText('factOpen'), value: <Amount value={row.openCents} sign="none" /> },
        { label: bankText('factBooking'), value: formatDate(row.bookingDate) },
        ...(row.valueDate
          ? [{ label: bankText('factValue'), value: formatDate(row.valueDate) }]
          : []),
        { label: bankText('factType'), value: bankText(TYPE_TEXT[row.type]) },
        { label: bankText('factCounterparty'), value: row.counterpartyName ?? '–' },
        ...(row.counterpartyIban
          ? [{ label: bankText('factIban'), value: row.counterpartyIban }]
          : []),
        { label: bankText('factReference'), value: row.reference ?? '–' },
        ...(row.lateReason ? [{ label: bankText('factLateReason'), value: row.lateReason }] : []),
        ...(row.state === 'ignored' && row.ignoreReason
          ? [
              {
                label: bankText('factIgnoreReason'),
                value: ignoreReasonText(row.ignoreReason),
                ...(row.ignoreNote ? { sub: row.ignoreNote } : {}),
              },
            ]
          : []),
        ...(row.original?.exchangeRate
          ? [
              {
                label: bankText('factOriginal'),
                value: bankText('factRate', { rate: row.original.exchangeRate }),
              },
            ]
          : []),
        {
          label: bankText('factSource'),
          value: row.import
            ? bankText('sourceImport', {
                file: row.import.fileName,
                date: formatDate(row.import.importedAt.slice(0, 10)),
              })
            : bankText('sourceManual'),
        },
      ]
    : [];

  const canIgnore =
    canWrite && row !== undefined && (row.state === 'open' || row.state === 'ignored');
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        title={row?.counterpartyName ?? bankText('sheetNoName')}
        status={row ? <StateBadge state={row.state} /> : undefined}
        meta={
          row
            ? bankText('sheetMeta', {
                date: formatDate(row.bookingDate),
                account: account?.name ?? '',
              })
            : undefined
        }
        footerStart={
          canIgnore ? (
            <Button
              variant="secondary"
              loading={ignore.isPending}
              onClick={() => {
                if (row.state === 'open') setAsking(true);
                else void toggleIgnore(null);
              }}
            >
              {bankText(row.state === 'ignored' ? 'unignore' : 'ignore')}
            </Button>
          ) : undefined
        }
        footer={
          <Button variant="secondary" onClick={onClose}>
            {bankText('close')}
          </Button>
        }
      >
        {query.isPending ? <Skeleton /> : null}
        {query.isError ? (
          <EmptyState
            kind="error"
            size="inline"
            title={bankText('detailLoadError')}
            actions={
              <Button
                variant="secondary"
                onClick={() => {
                  void query.refetch();
                }}
              >
                {bankText('retry')}
              </Button>
            }
          />
        ) : null}
        {problem ? <Banner variant="inline" tone="critical" title={problem} /> : null}
        {asking && row ? (
          <IgnoreDialog
            income={row.amountCents > 0}
            busy={ignore.isPending}
            problem={askProblem}
            onConfirm={(request) => {
              void toggleIgnore(request);
            }}
            onClose={() => {
              setAsking(false);
              setAskProblem(null);
            }}
          />
        ) : null}
        {row ? (
          <>
            <SheetSection label={bankText('sectionFacts')}>
              <KeyValueList items={facts} />
            </SheetSection>
            <SheetSection label={bankText('sectionAllocations')}>
              <AllocationCard owner={{ transactionId: id }} bare />
            </SheetSection>
            <SheetSection label={bankText('sectionNote')}>
              <FormField label={bankText('noteLabel')}>
                <Input
                  multiline="auto"
                  value={noteText}
                  maxLength={1000}
                  readOnly={!canWrite}
                  placeholder={bankText('notePlaceholder')}
                  onChange={(event) => {
                    setDraft(event.target.value);
                  }}
                />
              </FormField>
              {canWrite ? (
                <div>
                  <Button
                    variant="secondary"
                    loading={note.isPending}
                    disabled={noteText.trim() === (row.note ?? '')}
                    onClick={() => {
                      void saveNote();
                    }}
                  >
                    {bankText('noteSave')}
                  </Button>
                </div>
              ) : null}
            </SheetSection>
            {row.raw ? (
              <SheetSection label={bankText('sectionRaw')}>
                <KeyValueList
                  density="compact"
                  items={Object.entries(row.raw).map(([label, value]) => ({
                    label,
                    value: value === '' ? '–' : value,
                  }))}
                />
                <span className="text-meta text-muted">{bankText('sectionRawHint')}</span>
              </SheetSection>
            ) : null}
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
