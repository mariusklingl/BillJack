// SCR-52: the year-end check – every point open or done, with a way to it; the numbers of the
// year; what closing does; and "Jahr abschließen" (owner only), confirmed by typing the year.
// A closed year shows its stored EÜR.
import type { YearEndCheckCode, YearEndCheckItem } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { isApiError, useApiClient, useCan } from '../../api/index.ts';
import {
  Banner,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogItem,
  DialogList,
  EmptyState,
  FormField,
  Input,
  KeyValueList,
  ListPage,
  PageHeader,
  StatusBadge,
  formatDate,
  formatMoney,
  toast,
} from '../../ui/index.ts';
import {
  closeRefusalOf,
  euerOptions,
  snapshotPdfPath,
  useCloseYear,
  yearEndOptions,
  type CloseRefusal,
} from './api.ts';
import { controlSums } from './ElsterPage.tsx';
import { usePeriod, YearSelect } from './period.tsx';
import { reportText } from './reports.messages.ts';

/** Where a point of the check is dealt with. */
const ACTION: Partial<Record<YearEndCheckCode, string>> = {
  unallocated_transactions: '/bank',
  drafts: '/invoices',
  unpaid_bank_receipts: '/receipts',
  unassigned_categories: '/settings/categories',
  gifts_without_recipient: '/receipts',
  year_change_payments: '/bank',
  depreciation_pending: '/assets',
  bank_coverage: '/bank/imports',
  asset_refunds: '/assets',
};

function checkLabel(item: YearEndCheckItem): string {
  return reportText(`check_${item.code}`);
}

function checkDetail(item: YearEndCheckItem, year: number): string | null {
  if (item.code === 'year_change_payments' && item.appliedCount > 0 && item.done) {
    return reportText('check_year_change_applied', { count: item.appliedCount });
  }
  if (item.done) return null;
  const open = reportText(`check_${item.code}_open`, { count: item.count, next: year + 1 });
  if (item.code === 'year_change_payments' && item.appliedCount > 0) {
    return `${open} ${reportText('check_year_change_applied', { count: item.appliedCount })}`;
  }
  return open;
}

function CheckRow({ item, year }: { readonly item: YearEndCheckItem; readonly year: number }) {
  const detail = checkDetail(item, year);
  const target = ACTION[item.code];
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 border-b-hairline border-line py-3 last:border-b-0">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="font-semibold">{checkLabel(item)}</span>
        {detail ? <span className="text-muted">{detail}</span> : null}
      </div>
      <div className="flex items-center gap-2">
        {item.done ? (
          <StatusBadge status="assigned">{reportText('checkDone')}</StatusBadge>
        ) : item.severity === 'hint' ? (
          <StatusBadge status="draft">{reportText('checkHint')}</StatusBadge>
        ) : (
          <StatusBadge status="open">{reportText('checkOpen')}</StatusBadge>
        )}
        {!item.done && target ? (
          <Button variant="secondary" size="sm" asChild>
            <Link to={target}>{reportText('checkAction')}</Link>
          </Button>
        ) : null}
      </div>
    </li>
  );
}

function RefusalBanner({ refusal }: { readonly refusal: CloseRefusal }) {
  switch (refusal.kind) {
    case 'blockers':
      return (
        <div className="flex flex-col gap-2">
          <Banner variant="inline" tone="critical" title={reportText('closeErrorBlockers')} />
          <DialogList>
            {refusal.blockers.map((code) => (
              <DialogItem key={code} status="missing">
                {reportText(`check_${code}`)}
              </DialogItem>
            ))}
          </DialogList>
        </div>
      );
    case 'closed':
      return <Banner variant="inline" tone="critical" title={reportText('closeErrorClosed')} />;
    case 'pdf':
      return <Banner variant="inline" tone="critical" title={reportText('closeErrorPdf')} />;
    case 'other':
      return <Banner variant="inline" tone="critical" title={reportText('closeErrorOther')} />;
  }
}

function CloseDialog({ year, onClose }: { readonly year: number; readonly onClose: () => void }) {
  const close = useCloseYear();
  const [typed, setTyped] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [refusal, setRefusal] = useState<CloseRefusal | null>(null);
  const matches = typed.trim() === String(year);

  const confirm = async () => {
    setSubmitted(true);
    if (!matches || close.isPending) return;
    setRefusal(null);
    try {
      await close.mutateAsync(year);
      toast({ tone: 'positive', title: reportText('closedToast', { year }) });
      onClose();
    } catch (error) {
      setRefusal(closeRefusalOf(error));
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !close.isPending && onClose()}>
      <DialogContent
        busy={close.isPending}
        tone="critical"
        title={reportText('closeDialogTitle', { year })}
        description={reportText('closeDialogText')}
        footer={
          <DialogFooter
            tone="critical"
            confirm={{
              label: reportText('closeConfirm'),
              loading: close.isPending,
              onClick: () => {
                void confirm();
              },
            }}
          />
        }
      >
        <div className="flex flex-col gap-4">
          <FormField
            label={reportText('closeConfirmLabel', { year })}
            error={submitted && !matches ? reportText('closeConfirmMismatch', { year }) : undefined}
          >
            <Input
              inputMode="numeric"
              autoComplete="off"
              value={typed}
              onChange={(event) => {
                setTyped(event.target.value);
              }}
            />
          </FormField>
          {refusal ? <RefusalBanner refusal={refusal} /> : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function YearEndPage() {
  const client = useApiClient();
  const canManage = useCan('manage');
  const { period, setPeriod } = usePeriod(false);
  const year = period.year;
  const check = useQuery(yearEndOptions(client, year));
  const report = useQuery(euerOptions(client, { year }));
  const [closing, setClosing] = useState(false);
  const data = check.data;

  const filters = (
    <YearSelect
      value={year}
      onChange={(next) => {
        setPeriod({ year: next });
      }}
    />
  );
  const header = (
    <PageHeader
      title={reportText('yearEndTitleYear', { year })}
      subtitle={
        data
          ? reportText(data.deadline.moved ? 'deadlineMoved' : 'deadline', {
              date: formatDate(data.deadline.date),
            })
          : undefined
      }
    />
  );

  if (check.isError) {
    return (
      <ListPage
        header={header}
        filters={filters}
        table={
          <EmptyState
            kind="error"
            title={reportText('yearEndError')}
            description={
              isApiError(check.error) && check.error.isNetworkError
                ? undefined
                : reportText('errorText')
            }
            actions={
              <Button
                variant="secondary"
                onClick={() => {
                  void check.refetch();
                }}
              >
                {reportText('retry')}
              </Button>
            }
          />
        }
      />
    );
  }

  if (!data) {
    return (
      <ListPage
        header={header}
        filters={filters}
        table={
          <Card variant="section" title={reportText('checkTitle')}>
            <KeyValueList loading items={[{ label: reportText('checkTitle') }]} />
          </Card>
        }
      />
    );
  }

  const figures = [
    ...(report.data ? controlSums(report.data, formatMoney) : []),
    { label: reportText('figureWithdrawals'), value: formatMoney(data.totals.withdrawalsCents) },
    { label: reportText('figureDeposits'), value: formatMoney(data.totals.depositsCents) },
  ];

  const body = (
    <div className="flex flex-col gap-6">
      {data.snapshot ? (
        <Banner
          tone="locked"
          title={reportText('closedTitle', { year })}
          action={
            <Button variant="secondary" size="sm" asChild>
              <a href={snapshotPdfPath(client, year)} download>
                {reportText('snapshotPdf')}
              </a>
            </Button>
          }
        >
          {reportText('closedText', { date: formatDate(data.snapshot.generatedAt.slice(0, 10)) })}
        </Banner>
      ) : null}
      {!data.snapshot ? (
        <Card variant="section" title={reportText('checkTitle')}>
          <ul aria-label={reportText('checkTitle')} className="m-0 flex list-none flex-col p-0">
            {data.items.map((item) => (
              <CheckRow key={item.code} item={item} year={year} />
            ))}
          </ul>
        </Card>
      ) : null}
      <Card variant="section" title={reportText('figuresTitle')}>
        <KeyValueList items={figures} />
        <Button variant="secondary" size="sm" asChild>
          <Link to="/reports/euer" search={{ year }}>
            {reportText('euerTitle')}
          </Link>
        </Button>
      </Card>
      {!data.snapshot ? (
        <Card variant="section" title={reportText('whatHappensTitle')}>
          <ul className="m-0 flex flex-col gap-1 pl-5">
            <li>{reportText('whatHappens1')}</li>
            <li>{reportText('whatHappens2')}</li>
            <li>{reportText('whatHappens3')}</li>
          </ul>
          <div className="flex flex-col items-start gap-2">
            <Button
              variant="primary"
              disabled={!canManage || !data.closable}
              onClick={() => {
                setClosing(true);
              }}
            >
              {reportText('closeAction', { year })}
            </Button>
            {!canManage ? (
              <p className="m-0 text-muted">{reportText('closeOwnerOnly')}</p>
            ) : !data.closable ? (
              <p className="m-0 text-muted">{reportText('closeBlocked')}</p>
            ) : null}
          </div>
        </Card>
      ) : null}
    </div>
  );

  return (
    <>
      <ListPage header={header} filters={filters} table={body} />
      {closing ? (
        <CloseDialog
          year={year}
          onClose={() => {
            setClosing(false);
          }}
        />
      ) : null}
    </>
  );
}
