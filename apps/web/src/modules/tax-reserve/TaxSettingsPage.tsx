// Einstellungen › Steuer: the switch of the reserve with the user's own rate,
// the prepayment notices per year with "Neuer Bescheid", and what was saved before – read only,
// because settings and notices are only ever appended. Owners and administrators change it
// (`manage`); everybody else reads. BillJack computes no tax: the rate comes from the user.
import type { TaxPrepaymentNotice, TaxReserveSettings } from '@billjack/contracts';
import { addCents } from '@billjack/domain';
import type { UseQueryResult } from '@tanstack/react-query';
import { useQuery } from '@tanstack/react-query';
import { CircleCheck, Plus } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useApiClient, useCan } from '../../api/index.ts';
import {
  Amount,
  Badge,
  Banner,
  Button,
  DataTable,
  DateInput,
  FormField,
  FormSection,
  Input,
  MoneyInput,
  Skeleton,
  SkeletonStatus,
  Switch,
  formatDate,
  formatMoney,
  toast,
  type DataTableColumn,
} from '../../ui/index.ts';
import { SettingsFrame } from '../settings/public.ts';
import {
  noticesOptions,
  reserveSettingsOptions,
  useCreateNotice,
  useSaveReserveSettings,
} from './api.ts';
import { formatRate, parseRate, rateInputText } from './rate.ts';
import { taxReserveText } from './tax-reserve.messages.ts';

export function TaxSettingsPage() {
  const client = useApiClient();
  const settings = useQuery(reserveSettingsOptions(client));
  const notices = useQuery(noticesOptions(client));
  const canManage = useCan('manage');
  return (
    <SettingsFrame title={taxReserveText('pageTitle')} lead={taxReserveText('lead')}>
      {canManage ? null : (
        <Banner variant="inline" tone="info" title={taxReserveText('readOnly')} />
      )}
      <Boundary query={settings}>
        {(data) => (
          <>
            {/* A saved setting starts the form anew. */}
            <ReserveForm key={data.history[0]?.id ?? 'new'} settings={data} canManage={canManage} />
            <History settings={data} />
          </>
        )}
      </Boundary>
      <Boundary query={notices}>
        {(data) => <Notices notices={data.items} canManage={canManage} />}
      </Boundary>
    </SettingsFrame>
  );
}

/** Loading, error with retry, or the content. */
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
        <SkeletonStatus>{taxReserveText('loading')}</SkeletonStatus>
        <Skeleton shape="title" width="40%" />
        <Skeleton shape="block" />
      </div>
    );
  }
  if (query.isError || query.data === undefined) {
    return (
      <Banner
        tone="critical"
        title={taxReserveText('loadFailed')}
        action={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void query.refetch();
            }}
          >
            {taxReserveText('retry')}
          </Button>
        }
      >
        {taxReserveText('loadFailedText')}
      </Banner>
    );
  }
  return <>{children(query.data)}</>;
}

const failed = () => {
  toast({
    tone: 'critical',
    title: taxReserveText('failed'),
    description: taxReserveText('failedText'),
  });
};

function ReserveForm({
  settings,
  canManage,
}: {
  settings: TaxReserveSettings;
  canManage: boolean;
}) {
  const [enabled, setEnabled] = useState(settings.enabled);
  const [rate, setRate] = useState(settings.rateBp === null ? '' : rateInputText(settings.rateBp));
  const [error, setError] = useState<string | null>(null);
  const save = useSaveReserveSettings();

  const submit = () => {
    const rateBp = parseRate(rate);
    if (rateBp === undefined) {
      setError(taxReserveText('rateInvalid'));
      return;
    }
    if (enabled && rateBp === null) {
      setError(taxReserveText('rateRequired'));
      return;
    }
    setError(null);
    save.mutate(
      { enabled, rateBp },
      {
        onSuccess: () => {
          toast({ tone: 'positive', title: taxReserveText('saved') });
        },
        onError: failed,
      },
    );
  };

  return (
    <form
      noValidate
      aria-label={taxReserveText('reserveTitle')}
      className="m-0"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <FormSection
        variant="settings"
        title={taxReserveText('reserveTitle')}
        description={taxReserveText('reserveDescription')}
        footer={
          canManage ? (
            <Button type="submit" variant="primary" icon={CircleCheck} loading={save.isPending}>
              {taxReserveText('save')}
            </Button>
          ) : undefined
        }
      >
        <Switch
          layout="between"
          label={taxReserveText('switchLabel')}
          description={taxReserveText('switchHint')}
          checked={enabled}
          disabled={!canManage}
          onCheckedChange={setEnabled}
        />
        <FormField
          label={taxReserveText('rateLabel')}
          hint={taxReserveText('rateHint')}
          required={enabled}
          {...(error === null ? {} : { error })}
        >
          <Input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={rate}
            disabled={!canManage}
            onChange={(event) => {
              setRate(event.target.value);
            }}
          />
        </FormField>
      </FormSection>
    </form>
  );
}

function History({ settings }: { settings: TaxReserveSettings }) {
  return (
    <section aria-labelledby="tax-reserve-history" className="flex flex-col gap-2">
      <h2 id="tax-reserve-history" className="text-section m-0">
        {taxReserveText('historyTitle')}
      </h2>
      {settings.history.length === 0 ? (
        <p className="m-0 text-muted">{taxReserveText('historyEmpty')}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {settings.history.map((row) => (
            <li key={row.id} className="text-body">
              {row.enabled && row.rateBp !== null
                ? taxReserveText('historyOn', {
                    date: formatDate(row.validFrom),
                    rate: formatRate(row.rateBp),
                  })
                : taxReserveText('historyOff', { date: formatDate(row.validFrom) })}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const QUARTERS = [1, 2, 3, 4] as const;
const MONTH_OF_QUARTER = { 1: '03', 2: '06', 3: '09', 4: '12' } as const;
type QuarterKey = 'q1Cents' | 'q2Cents' | 'q3Cents' | 'q4Cents';
const quarterKey = (quarter: (typeof QUARTERS)[number]): QuarterKey => `q${quarter}Cents`;

function Notices({
  notices,
  canManage,
}: {
  notices: readonly TaxPrepaymentNotice[];
  canManage: boolean;
}) {
  const [creating, setCreating] = useState(false);
  const columns = useMemo<DataTableColumn<TaxPrepaymentNotice>[]>(
    () => [
      {
        key: 'year',
        header: taxReserveText('colYear'),
        cell: (row) => <span className="font-semibold">{row.taxYear}</span>,
        nowrap: true,
      },
      ...QUARTERS.map((quarter): DataTableColumn<TaxPrepaymentNotice> => ({
        key: `q${String(quarter)}`,
        header: taxReserveText('colQuarter', { quarter }),
        cell: (row) => <Amount value={row[quarterKey(quarter)]} />,
        align: 'end',
        nowrap: true,
      })),
      {
        key: 'total',
        header: taxReserveText('colTotal'),
        cell: (row) => <Amount value={row.totalCents} />,
        align: 'end',
        nowrap: true,
      },
      {
        key: 'noticeDate',
        header: taxReserveText('colNoticeDate'),
        cell: (row) => (row.noticeDate === null ? '–' : formatDate(row.noticeDate)),
        nowrap: true,
      },
      {
        key: 'state',
        header: taxReserveText('colState'),
        cell: (row) => (
          <Badge tone={row.current ? 'positive' : 'muted'} variant="plain">
            {row.current ? taxReserveText('noticeCurrent') : taxReserveText('noticeReplaced')}
          </Badge>
        ),
      },
    ],
    [],
  );

  return (
    <section aria-labelledby="tax-reserve-notices" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h2 id="tax-reserve-notices" className="text-section m-0">
          {taxReserveText('noticesTitle')}
        </h2>
        {canManage && !creating ? (
          <Button
            variant="secondary"
            size="sm"
            icon={Plus}
            onClick={() => {
              setCreating(true);
            }}
          >
            {taxReserveText('newNotice')}
          </Button>
        ) : null}
      </div>
      <p className="m-0 text-body text-muted">{taxReserveText('noticesDescription')}</p>
      {creating ? (
        <NoticeForm
          onDone={() => {
            setCreating(false);
          }}
        />
      ) : null}
      <DataTable
        label={taxReserveText('noticesLabel')}
        columns={columns}
        data={notices}
        getRowId={(row) => row.id}
        density="compact"
        state={
          notices.length === 0
            ? {
                kind: 'empty',
                title: taxReserveText('noticesEmpty'),
                description: taxReserveText('noticesEmptyText'),
              }
            : { kind: 'ready' }
        }
      />
    </section>
  );
}

type NoticeDraft = {
  year: string;
  q1Cents: number | null;
  q2Cents: number | null;
  q3Cents: number | null;
  q4Cents: number | null;
  noticeDate: string | null;
};

type NoticeErrors = Partial<Record<'year' | QuarterKey, string>>;

function NoticeForm({ onDone }: { onDone: () => void }) {
  const [draft, setDraft] = useState<NoticeDraft>({
    year: String(new Date().getFullYear()),
    q1Cents: null,
    q2Cents: null,
    q3Cents: null,
    q4Cents: null,
    noticeDate: null,
  });
  const [errors, setErrors] = useState<NoticeErrors>({});
  const create = useCreateNotice();
  const total = addCents(...QUARTERS.map((quarter) => draft[quarterKey(quarter)] ?? 0));

  const submit = () => {
    const problems: NoticeErrors = {};
    const year = Number(draft.year.trim());
    if (!/^\d{4}$/.test(draft.year.trim()) || year < 2020 || year > 2100) {
      problems.year = taxReserveText('yearInvalid');
    }
    for (const quarter of QUARTERS) {
      const value = draft[quarterKey(quarter)];
      if (value === null || value < 0)
        problems[quarterKey(quarter)] = taxReserveText('amountRequired');
    }
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;
    create.mutate(
      {
        taxYear: year,
        q1Cents: draft.q1Cents ?? 0,
        q2Cents: draft.q2Cents ?? 0,
        q3Cents: draft.q3Cents ?? 0,
        q4Cents: draft.q4Cents ?? 0,
        noticeDate: draft.noticeDate,
      },
      {
        onSuccess: () => {
          toast({ tone: 'positive', title: taxReserveText('noticeSaved') });
          onDone();
        },
        onError: failed,
      },
    );
  };

  return (
    <form
      noValidate
      aria-label={taxReserveText('newNoticeTitle')}
      className="m-0"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <FormSection
        variant="settings"
        title={taxReserveText('newNoticeTitle')}
        columns="2"
        footer={
          <>
            <span className="text-body me-auto">
              {taxReserveText('sum', { amount: formatMoney(total) })}
            </span>
            <Button variant="quiet" onClick={onDone}>
              {taxReserveText('cancel')}
            </Button>
            <Button type="submit" variant="primary" icon={CircleCheck} loading={create.isPending}>
              {taxReserveText('saveNotice')}
            </Button>
          </>
        }
      >
        <FormField
          label={taxReserveText('yearLabel')}
          required
          {...(errors.year === undefined ? {} : { error: errors.year })}
        >
          <Input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={draft.year}
            onChange={(event) => {
              setDraft((current) => ({ ...current, year: event.target.value }));
            }}
          />
        </FormField>
        <FormField
          label={taxReserveText('noticeDateLabel')}
          hint={taxReserveText('noticeDateHint')}
        >
          <DateInput
            presets={[]}
            value={draft.noticeDate}
            onValueChange={(value) => {
              setDraft((current) => ({ ...current, noticeDate: value }));
            }}
          />
        </FormField>
        {QUARTERS.map((quarter) => {
          const key = quarterKey(quarter);
          const error = errors[key];
          return (
            <FormField
              key={quarter}
              label={taxReserveText('quarterLabel', {
                quarter,
                month: MONTH_OF_QUARTER[quarter],
              })}
              required
              {...(error === undefined ? {} : { error })}
            >
              <MoneyInput
                value={draft[key]}
                onValueChange={(cents) => {
                  setDraft((current) => ({ ...current, [key]: cents }));
                }}
              />
            </FormField>
          );
        })}
      </FormSection>
    </form>
  );
}
