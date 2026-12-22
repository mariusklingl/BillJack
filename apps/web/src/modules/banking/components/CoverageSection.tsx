// The statement coverage of the bank accounts on the import history (R-BANK-07):
// per account a timeline of the covered stretches of a year, the gaps and the stretches confirmed
// as "no movements" – with the table beside it as the accessible version. A gap offers to import
// the statement or to confirm that nothing happened; a confirmation can be taken back.
import type { AccountCoverage } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { isApiError, useApiClient, useCan } from '../../../api/index.ts';
import { apiErrorNotice, type ErrorNotice } from '../../../forms/index.ts';
import {
  Banner,
  Button,
  CoverageTimeline,
  Dialog,
  DialogContent,
  DialogFooter,
  EmptyState,
  formatDate,
  Select,
  Skeleton,
  toast,
  type CoverageSegment,
} from '../../../ui/index.ts';
import { coverageOptions, useConfirmCoverage, useWithdrawCoverage } from '../api.ts';
import { bankText } from '../bank.messages.ts';

const FIRST_YEAR = 2020;

type Pending = {
  readonly account: AccountCoverage;
  readonly from: string;
  readonly to: string;
};

const periodOf = (from: string, to: string): string =>
  from === to
    ? formatDate(from)
    : bankText('covPeriod', { from: formatDate(from), to: formatDate(to) });

/** The cause of a refused confirmation, in words. */
function confirmNotice(error: unknown): ErrorNotice {
  if (isApiError(error)) {
    if (error.code === 'BANK_COVERAGE_HAS_MOVEMENTS') {
      return { title: bankText('covErrMovements'), text: bankText('covErrMovementsText') };
    }
    if (error.code === 'VALIDATION_FAILED') return { title: bankText('covErrFuture') };
  }
  return apiErrorNotice(error);
}

function ConfirmDialog({ pending, onClose }: { pending: Pending; onClose: () => void }) {
  const confirm = useConfirmCoverage();
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const period = periodOf(pending.from, pending.to);
  const submit = async () => {
    setNotice(null);
    try {
      await confirm.mutateAsync({
        accountId: pending.account.accountId,
        from: pending.from,
        to: pending.to,
      });
    } catch (error) {
      setNotice(confirmNotice(error));
      return;
    }
    toast({ tone: 'positive', title: bankText('covConfirmed', { period }) });
    onClose();
  };
  return (
    <Dialog
      variant="form"
      open
      onOpenChange={(open) => {
        if (!open && !confirm.isPending) onClose();
      }}
    >
      <DialogContent
        busy={confirm.isPending}
        title={bankText('covDialogTitle')}
        description={bankText('covDialogText', { account: pending.account.name, period })}
        footer={
          <DialogFooter
            confirm={{
              label: bankText('covDialogConfirm'),
              loading: confirm.isPending,
              onClick: () => {
                void submit();
              },
            }}
          />
        }
      >
        {notice ? (
          <Banner variant="inline" tone="critical" title={notice.title}>
            {notice.text}
          </Banner>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function AccountTimeline({
  account,
  year,
  today,
  canWrite,
  onImport,
  onConfirm,
}: {
  account: AccountCoverage;
  year: number;
  today: string;
  canWrite: boolean;
  onImport: (accountId: string) => void;
  onConfirm: (pending: Pending) => void;
}) {
  const withdraw = useWithdrawCoverage();
  const segments = useMemo<CoverageSegment[]>(
    () => [
      ...account.covered.map((range) => ({
        key: `covered:${range.from}`,
        kind: 'covered' as const,
        ...range,
      })),
      ...account.confirmed.map((range) => ({
        key: `confirmed:${range.id}`,
        kind: 'confirmed' as const,
        from: range.from,
        to: range.to,
      })),
      ...account.gaps.map((gap) => ({
        key: `gap:${gap.from}`,
        kind: 'gap' as const,
        from: gap.from,
        to: gap.to,
      })),
    ],
    [account],
  );
  const takeBack = async (segment: CoverageSegment) => {
    const id = segment.key.slice('confirmed:'.length);
    const range = account.confirmed.find((entry) => entry.id === id);
    if (!range) return;
    try {
      await withdraw.mutateAsync(id);
    } catch (error) {
      toast({
        tone: 'critical',
        title:
          isApiError(error) && error.code === 'BANK_COVERAGE_ALREADY_WITHDRAWN'
            ? bankText('covErrAlready')
            : bankText('covErrOther'),
      });
      return;
    }
    toast({
      tone: 'positive',
      title: bankText('covWithdrawn', { period: periodOf(range.from, range.to) }),
    });
  };

  const actions = (segment: CoverageSegment) => {
    const period = periodOf(segment.from, segment.to);
    if (segment.kind === 'gap') {
      return (
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="secondary"
            aria-label={bankText('covImportLabel', { period })}
            onClick={() => {
              onImport(account.accountId);
            }}
          >
            {bankText('covImport')}
          </Button>
          <Button
            variant="secondary"
            aria-label={bankText('covConfirmActionLabel', { period })}
            onClick={() => {
              // A confirmation never ends in the future.
              onConfirm({
                account,
                from: segment.from,
                to: segment.to > today ? today : segment.to,
              });
            }}
          >
            {bankText('covConfirmAction')}
          </Button>
        </div>
      );
    }
    if (segment.kind === 'confirmed') {
      return (
        <Button
          variant="secondary"
          loading={withdraw.isPending}
          aria-label={bankText('covWithdrawLabel', { period })}
          onClick={() => {
            void takeBack(segment);
          }}
        >
          {bankText('covWithdraw')}
        </Button>
      );
    }
    return null;
  };

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {!account.hasImports ? (
        <EmptyState
          size="inline"
          kind="first-run"
          title={bankText('covNone')}
          description={bankText('covNoneText', { account: account.name })}
          actions={
            canWrite ? (
              <Button
                variant="primary"
                onClick={() => {
                  onImport(account.accountId);
                }}
              >
                {bankText('covImport')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {account.stale && account.daysSinceLastCovered !== null && account.lastCoveredDay ? (
            <Banner
              variant="inline"
              tone="warning"
              title={bankText('covStale', { count: account.daysSinceLastCovered })}
            >
              {bankText('covStaleText', { date: formatDate(account.lastCoveredDay) })}
            </Banner>
          ) : null}
          {(account.incomplete ?? [])
            .filter(
              (range) =>
                range.from <= `${String(year)}-12-31` && range.to >= `${String(year)}-01-01`,
            )
            .map((range) => (
              <Banner
                key={range.importId}
                variant="inline"
                tone="warning"
                title={bankText('covIncomplete', {
                  period: bankText('covPeriod', {
                    from: formatDate(range.from),
                    to: formatDate(range.to),
                  }),
                })}
              >
                {bankText('covIncompleteText', { count: range.rowsInvalid })}
              </Banner>
            ))}
          <CoverageTimeline
            title={bankText('covTimelineTitle', { year })}
            meta={account.name}
            from={`${String(year)}-01-01`}
            to={`${String(year)}-12-31`}
            today={today}
            segments={segments}
            emptyText={bankText('covNoSegments', { year })}
            {...(canWrite ? { renderActions: actions } : {})}
          />
        </>
      )}
    </div>
  );
}

export function CoverageSection({
  accountId,
  year,
  onYear,
  onImport,
}: {
  /** Only this account; `null` = all bank accounts. */
  accountId: string | null;
  /** The year of the timelines; `null` = the year of today. */
  year: number | null;
  onYear: (year: number) => void;
  onImport: (accountId: string) => void;
}) {
  const client = useApiClient();
  const canWrite = useCan('write');
  const query = useQuery(coverageOptions(client));
  const [pending, setPending] = useState<Pending | null>(null);

  if (query.isError && query.data === undefined) {
    return (
      <EmptyState
        kind="error"
        size="inline"
        title={bankText('covError')}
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
    );
  }
  if (query.data === undefined) return <Skeleton width="100%" />;

  const today = query.data.today;
  const current = Number(today.slice(0, 4));
  const shownYear = year ?? current;
  const accounts = query.data.accounts.filter(
    (account) => accountId === null || account.accountId === accountId,
  );
  if (accounts.length === 0) return null;
  const last = Math.max(current, shownYear);
  const years = Array.from({ length: last - FIRST_YEAR + 1 }, (_, index) => last - index);

  return (
    <section aria-label={bankText('covTitle')} className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-strong m-0 font-semibold">{bankText('covTitle')}</h2>
          <p className="text-meta m-0 text-muted">{bankText('covSubtitle')}</p>
        </div>
        <Select
          size="sm"
          aria-label={bankText('covYearLabel')}
          options={years.map((value) => ({ value: String(value), label: String(value) }))}
          value={String(shownYear)}
          onValueChange={(next) => {
            onYear(Number(next));
          }}
        />
      </div>
      {accounts.map((account) => (
        <AccountTimeline
          key={account.accountId}
          account={account}
          year={shownYear}
          today={today}
          canWrite={canWrite}
          onImport={onImport}
          onConfirm={setPending}
        />
      ))}
      {pending ? (
        <ConfirmDialog
          pending={pending}
          onClose={() => {
            setPending(null);
          }}
        />
      ) : null}
    </section>
  );
}
