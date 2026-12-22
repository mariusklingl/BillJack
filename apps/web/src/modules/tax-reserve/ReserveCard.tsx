// The card "Rücklage" on the overview (R-RES-01, R-FRIST-02): what should be put
// aside by the user's own rate, what is paid, what is open; beside it the bank balance and, for
// information, § 13b of the running quarter. Every figure comes from the server; the card
// computes nothing. Switched off, not loaded yet or failed: it renders nothing – the overview
// never waits for it and never shows an extra loading state.
import type { TaxReserveOverview } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useApiClient } from '../../api/index.ts';
import {
  Amount,
  Badge,
  Banner,
  Card,
  KeyValueList,
  StatTile,
  StatTileRow,
  formatDate,
  formatMoney,
} from '../../ui/index.ts';
import { reserveOverviewOptions } from './api.ts';
import { formatRate } from './rate.ts';
import { taxReserveText } from './tax-reserve.messages.ts';

type Reserve = Extract<TaxReserveOverview, { enabled: true }>;

/** The day of an import, in the user's time zone. */
const importDay = new Intl.DateTimeFormat('de-DE', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

export function ReserveCard() {
  const client = useApiClient();
  const query = useQuery(reserveOverviewOptions(client));
  const data = query.data;
  if (!data?.enabled) return null;
  return <ReserveFigures data={data} />;
}

function quarterLabel(period: string): string {
  return period.replace(/^(\d{4})-Q(\d)$/, 'Q$2 $1');
}

function ReserveFigures({ data }: { readonly data: Reserve }) {
  const rate = formatRate(data.rateBp);
  return (
    <Card
      variant="section"
      title={taxReserveText('cardTitle')}
      meta={taxReserveText('cardMeta', { rate, year: data.year })}
      footer={
        <span className="flex flex-wrap items-baseline justify-between gap-4">
          <span className="text-meta text-muted">{taxReserveText('disclaimer')}</span>
          <Link to="/settings/tax" className="text-meta text-accent-text">
            {taxReserveText('toSettings')}
          </Link>
        </span>
      }
    >
      <div className="flex flex-col gap-6">
        <StatTileRow variant="divided" aria-label={taxReserveText('cardTitle')}>
          <StatTile
            label={taxReserveText('target')}
            value={formatMoney(data.targetCents)}
            sub={taxReserveText('targetSub', { rate, profit: formatMoney(data.profitCents) })}
          />
          <StatTile
            label={taxReserveText('paid')}
            value={formatMoney(data.paidCents)}
            sub={taxReserveText('paidSub')}
          />
          <StatTile label={taxReserveText('open')} value={formatMoney(data.openCents)} />
        </StatTileRow>
        {data.overpaidCents > 0 ? (
          <Banner
            variant="inline"
            tone="info"
            title={taxReserveText('overpaid', { amount: formatMoney(data.overpaidCents) })}
          />
        ) : null}
        {data.categoryId === null ? (
          <Banner variant="inline" tone="warning" title={taxReserveText('noCategory')} />
        ) : null}
        <KeyValueList
          items={[
            {
              label: taxReserveText('bankBalance'),
              hint:
                data.bankBalance.lastImportAt === null
                  ? taxReserveText('bankBalanceNoImport')
                  : taxReserveText('bankBalanceAsOf', {
                      date: importDay.format(new Date(data.bankBalance.lastImportAt)),
                    }),
              value: <Amount value={data.bankBalance.totalCents} />,
              sub: taxReserveText('bankAccounts', { count: data.bankBalance.accountCount }),
            },
            {
              label: taxReserveText('reverseCharge', {
                quarter: quarterLabel(data.reverseCharge.period),
              }),
              hint: taxReserveText('reverseChargeHint'),
              value: <Amount value={data.reverseCharge.taxCents} />,
            },
          ]}
        />
        <Prepayments data={data} />
      </div>
    </Card>
  );
}

function Prepayments({ data }: { readonly data: Reserve }) {
  const title = taxReserveText('prepaymentsTitle', { year: data.year });
  if (data.prepayments === null) {
    return (
      <p className="m-0 text-meta text-muted">{taxReserveText('noNotice', { year: data.year })}</p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-section m-0">{title}</h3>
      <ul aria-label={title} className="m-0 flex list-none flex-col gap-1 p-0">
        {data.prepayments.quarters.map((quarter) => (
          <li key={quarter.quarter} className="flex flex-wrap items-baseline justify-between gap-4">
            <span>
              {taxReserveText('prepaymentQuarter', {
                quarter: quarter.quarter,
                date: formatDate(quarter.dueDate),
              })}
            </span>
            <span className="flex items-baseline gap-3">
              <Amount value={quarter.amountCents} />
              <Badge tone={quarter.paid ? 'positive' : 'warning'} variant="plain">
                {quarter.paid ? taxReserveText('prepaymentPaid') : taxReserveText('prepaymentOpen')}
              </Badge>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
