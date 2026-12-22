import { useId, type ComponentProps } from 'react';
import { formatAmount } from '../../format/amount.ts';
import { formatDate, formatMoney } from '../../format/index.ts';
import { cn } from '../../lib/cn.ts';
import { Skeleton, SkeletonStatus } from '../../primitives/Skeleton/index.ts';
import { chartText } from './Chart.messages.ts';

/** Cents per month; `null` = no value (the future, or no bookings). */
export type ChartBarSeries = {
  income: readonly (number | null)[];
  expense: readonly (number | null)[];
  /** Shown as the last table row only when given: the profit is the server's number. */
  profit?: readonly (number | null)[];
  /** The "Summe" column, only when given. */
  totals?: { income: number; expense: number; profit?: number };
};

export type ChartPoint = { date: string; cents: number };

type Common = Omit<ComponentProps<'figure'>, 'title' | 'children'> & {
  /** What is shown ("Monatsverlauf"). */
  title: string;
  /** The period ("Januar bis Juni 2027"). */
  meta?: string;
  state?: 'ready' | 'loading' | 'empty';
  /** Sentence in the plot when `empty` ("Noch keine Buchungen in 2027"). */
  emptyText?: string;
};

export type ChartProps =
  | (Common & {
      variant?: 'bars';
      series: ChartBarSeries;
      /** Month labels ("Jan" … "Dez"); their number is the number of columns. */
      months: readonly string[];
      /** The running (incomplete) month. */
      currentIndex?: number;
      /** Round maximum of the axis in cents; automatic when missing. */
      scaleMax?: number;
    })
  | (Common & {
      variant: 'line';
      series: readonly ChartPoint[];
      /** A dashed limit line with its label at the end (e.g. the small-business limit). */
      limit?: { cents: number; label: string };
    });

const STEPS = 3;

/** Next round step above the highest value: 1,000 € steps up to 10,000 €, above that 5,000 €. */
export function niceMax(highestCents: number): number {
  const step = highestCents <= 1_000_000 ? 100_000 : 500_000;
  return Math.max(step, Math.ceil(highestCents / step) * step);
}

const COLUMN = 'w-1/6';

/**
 * Income and expenses per month as bars over their table in the same column grid, or a small
 * line over time. Hand-written SVG, no chart library. The numbers are read from the table; the
 * plot is `aria-hidden`. Colour never carries meaning alone: series are named in the table, the
 * running month is hatched, outlined and marked "lfd.".
 */
export function Chart(props: ChartProps) {
  const { title, meta, state = 'ready', emptyText, className } = props;
  const uid = useId();
  const {
    variant: _variant,
    title: _title,
    meta: _meta,
    state: _state,
    emptyText: _emptyText,
    className: _className,
    series: _series,
    ...rest
  } = props as Common & { variant?: string; series: unknown };
  void [_variant, _title, _meta, _state, _emptyText, _className, _series];
  const figureRest = Object.fromEntries(
    Object.entries(rest).filter(
      ([key]) => !['months', 'currentIndex', 'scaleMax', 'limit'].includes(key),
    ),
  );
  return (
    <figure
      {...figureRest}
      aria-labelledby={`${uid}-title`}
      aria-busy={state === 'loading' || undefined}
      className={cn('m-0 flex min-w-0 flex-col gap-3 text-default', className)}
    >
      <figcaption className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span id={`${uid}-title`} className="text-strong font-semibold">
          {title}
        </span>
        {meta ? <span className="text-meta text-muted">{meta}</span> : null}
      </figcaption>
      {props.variant === 'line' ? (
        <LineBody {...props} state={state} emptyText={emptyText} />
      ) : (
        <BarsBody {...props} state={state} emptyText={emptyText} uid={uid} />
      )}
    </figure>
  );
}

function BarsBody({
  series,
  months,
  currentIndex,
  scaleMax,
  state = 'ready',
  emptyText,
  title,
  uid,
}: Extract<ChartProps, { series: ChartBarSeries }> & {
  state: 'ready' | 'loading' | 'empty';
  uid: string;
}) {
  const loading = state === 'loading';
  const empty = state === 'empty';
  const highest = Math.max(
    0,
    ...series.income.map((v) => v ?? 0),
    ...series.expense.map((v) => v ?? 0),
  );
  const max = scaleMax ?? niceMax(highest);
  const percent = (cents: number | null) => (cents === null ? 0 : (cents / max) * 100);
  const columnWidth = 100 / months.length;
  const rows: {
    key: 'income' | 'expense' | 'profit';
    label: string;
    values: readonly (number | null)[] | undefined;
    total?: number;
  }[] = [
    {
      key: 'income',
      label: chartText('income'),
      values: series.income,
      total: series.totals?.income,
    },
    {
      key: 'expense',
      label: chartText('expense'),
      values: series.expense,
      total: series.totals?.expense,
    },
  ];
  const dash = chartText('empty');
  const cell = (cents: number | null | undefined) =>
    loading ? (
      <Skeleton width="60%" />
    ) : cents === null || cents === undefined ? (
      dash
    ) : (
      formatAmount(cents)
    );
  const head =
    'text-caps border-b-hairline border-line-strong pb-1.5 text-end font-semibold text-hint';
  return (
    <>
      {loading ? <SkeletonStatus>{chartText('loading', { title })}</SkeletonStatus> : null}
      <div aria-hidden="true" className="flex items-start">
        <div
          className={cn(
            COLUMN,
            'text-caps flex h-chart-plot flex-none flex-col items-end justify-between pe-3 text-hint',
          )}
        >
          {Array.from({ length: STEPS + 1 }, (_, i) => (
            <span key={i} className="leading-none">
              {formatAmount(Math.round((max - (max / STEPS) * i) / 100) * 100).replace(/,00$/, '')}{' '}
              €
            </span>
          ))}
        </div>
        <svg role="presentation" className="h-chart-plot min-w-0 flex-1 overflow-visible">
          <defs>
            <pattern
              id={`${uid}-hatch`}
              width="4"
              height="4"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <line x1="0" y1="0" x2="0" y2="4" strokeWidth="2" className="stroke-chart-income" />
            </pattern>
          </defs>
          {Array.from({ length: STEPS }, (_, i) => (
            <line
              key={i}
              x1="0"
              x2="100%"
              y1={`${String((i / STEPS) * 100)}%`}
              y2={`${String((i / STEPS) * 100)}%`}
              className="stroke-chart-grid"
            />
          ))}
          {months.map((month, index) => {
            const left = columnWidth * index;
            const running = index === currentIndex;
            const income = series.income[index] ?? null;
            const expense = series.expense[index] ?? null;
            const placeholder = loading ? 40 + ((index * 17) % 40) : null;
            return (
              <svg
                key={month}
                x={`${String(left)}%`}
                width={`${String(columnWidth)}%`}
                height="100%"
              >
                {(placeholder !== null
                  ? [[-16, placeholder, 'fill-line'] as const]
                  : [
                      [-16, percent(income), 'fill-chart-income'] as const,
                      [2, percent(expense), 'fill-chart-expense'] as const,
                    ]
                ).map(([offset, height, fill]) => (
                  <rect
                    key={offset}
                    x="50%"
                    y={`${String(100 - height)}%`}
                    width="14"
                    height={`${String(height)}%`}
                    transform={`translate(${String(offset)} 0)`}
                    fill={running ? `url(#${uid}-hatch)` : undefined}
                    className={cn(!running && fill, running && 'stroke-chart-income')}
                  />
                ))}
              </svg>
            );
          })}
          <line x1="0" x2="100%" y1="100%" y2="100%" className="stroke-chart-axis" />
        </svg>
        <div className={cn(COLUMN, 'flex-none')} />
      </div>
      <div aria-hidden="true" className="text-meta flex text-muted">
        <div className={cn(COLUMN, 'flex-none')} />
        <div className="flex min-w-0 flex-1">
          {months.map((month, index) => (
            <span
              key={month}
              className={cn(
                'min-w-0 flex-1 text-center',
                index === currentIndex && 'font-semibold text-default',
              )}
            >
              {index === currentIndex ? `${month} · ${chartText('current')}` : month}
            </span>
          ))}
        </div>
        <div className={cn(COLUMN, 'flex-none')} />
      </div>
      {empty && emptyText ? (
        <p className="text-body m-0 text-center text-muted">{emptyText}</p>
      ) : null}
      <div className="relative min-w-0 overflow-x-auto">
        <table className="text-meta w-full table-fixed border-collapse">
          <thead>
            <tr>
              <th scope="col" className={cn(head, COLUMN, 'text-start')}>
                {chartText('inEuro')}
              </th>
              {months.map((month, index) => (
                <th key={month} scope="col" className={head}>
                  {index === currentIndex ? chartText('currentHeader', { month }) : month}
                </th>
              ))}
              <th scope="col" className={cn(head, COLUMN)}>
                {chartText('sum')}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th
                  scope="row"
                  className="border-b-hairline border-line py-2 pe-2 text-start font-semibold"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'me-2.5 inline-block size-2.5 align-middle',
                      row.key === 'income' ? 'bg-chart-income' : 'bg-chart-expense',
                    )}
                  />
                  {row.label}
                </th>
                {months.map((month, index) => (
                  <td
                    key={month}
                    className="border-b-hairline border-line py-2 text-end tabular-nums"
                  >
                    {cell(row.values?.[index])}
                  </td>
                ))}
                <td className="border-b-hairline border-line py-2 text-end font-semibold tabular-nums">
                  {loading ? null : row.total === undefined ? dash : formatAmount(row.total)}
                </td>
              </tr>
            ))}
          </tbody>
          {series.profit ? (
            <tfoot>
              <tr className="font-semibold">
                <th
                  scope="row"
                  className="border-t-hairline border-b-total border-line-total py-2 text-start"
                >
                  {chartText('profit')}
                </th>
                {months.map((month, index) => (
                  <td
                    key={month}
                    className="border-t-hairline border-b-total border-line-total py-2 text-end tabular-nums"
                  >
                    {cell(series.profit?.[index])}
                  </td>
                ))}
                <td className="border-t-hairline border-b-total border-line-total py-2 text-end tabular-nums">
                  {loading
                    ? null
                    : series.totals?.profit === undefined
                      ? dash
                      : formatAmount(series.totals.profit)}
                </td>
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
    </>
  );
}

// THEME-GAP: the design gives the line plot a height of `space-12` (48 px) and a stroke of 1.75;
// the SVG uses these numbers as plain attributes (they are not classes).
function LineBody({
  series,
  limit,
  state = 'ready',
  emptyText,
  title,
}: Extract<ChartProps, { variant: 'line' }> & { state: 'ready' | 'loading' | 'empty' }) {
  const loading = state === 'loading';
  const values = series.map((point) => point.cents);
  const all = limit ? [...values, limit.cents] : values;
  const low = Math.min(...all);
  const high = Math.max(...all);
  const span = Math.max(1, high - low);
  const pad = span * 0.08;
  const y = (cents: number) => 100 - ((cents - (low - pad)) / (span + pad * 2)) * 100;
  const last = series.at(-1);
  const first = series[0];
  const points = series
    .map(
      (p, i) =>
        `${String(series.length === 1 ? 50 : (i / (series.length - 1)) * 100)},${String(y(p.cents))}`,
    )
    .join(' ');
  return (
    <>
      {loading ? <SkeletonStatus>{chartText('loading', { title })}</SkeletonStatus> : null}
      {state === 'empty' || series.length === 0 ? (
        <p className="text-body m-0 text-muted">{emptyText ?? ''}</p>
      ) : (
        <>
          <div className="flex items-center gap-3">
            <div className="relative h-12 min-w-0 flex-1" aria-hidden="true">
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="absolute inset-0 size-full overflow-visible"
              >
                {limit ? (
                  <line
                    x1="0"
                    x2="100"
                    y1={y(limit.cents)}
                    y2={y(limit.cents)}
                    strokeDasharray="4 3"
                    vectorEffect="non-scaling-stroke"
                    className="stroke-line-strong"
                  />
                ) : null}
                <polyline
                  points={points}
                  fill="none"
                  strokeWidth="1.75"
                  vectorEffect="non-scaling-stroke"
                  className="stroke-chart-income"
                />
              </svg>
              <svg className="absolute inset-0 size-full overflow-visible">
                <circle
                  cx="100%"
                  cy={`${String(last ? y(last.cents) : 50)}%`}
                  r="4"
                  className="fill-chart-income"
                />
              </svg>
            </div>
            {last ? (
              <span className="flex flex-col items-end">
                <span className="text-strong font-semibold tabular-nums">
                  {formatMoney(last.cents)}
                </span>
                <span className="text-meta text-muted">
                  {chartText('asOf', { date: formatDate(last.date) })}
                </span>
              </span>
            ) : null}
          </div>
          <div aria-hidden="true" className="text-meta flex justify-between text-muted">
            <span>{first ? formatDate(first.date) : ''}</span>
            <span>{limit?.label}</span>
            <span>{last ? formatDate(last.date) : ''}</span>
          </div>
          <table className="sr-only">
            <thead>
              <tr>
                <th scope="col">{chartText('date')}</th>
                <th scope="col">{chartText('value')}</th>
              </tr>
            </thead>
            <tbody>
              {series.map((point) => (
                <tr key={point.date}>
                  <th scope="row">{formatDate(point.date)}</th>
                  <td>{formatMoney(point.cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
