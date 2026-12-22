// The period of the reports – year, and optionally quarter or month – kept in the address, and
// the controls to change it (one row: year, kind of period, quarter or month).
import { useNavigate, useSearch } from '@tanstack/react-router';
import { SegmentedControl, Select } from '../../ui/index.ts';
import type { PeriodSearch } from './api.ts';
import { reportText } from './reports.messages.ts';

const FIRST_YEAR = 2020;

/** Until the end of July the year before is the one to report on, from August the current one. */
export function defaultYear(today = new Date()): number {
  return today.getMonth() < 7 ? today.getFullYear() - 1 : today.getFullYear();
}

const intIn = (value: unknown, min: number, max: number): number | undefined => {
  const number =
    typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isInteger(number) && number >= min && number <= max ? number : undefined;
};

export function readPeriod(raw: Record<string, unknown>, allowSubYear = true): PeriodSearch {
  const year = intIn(raw['year'], FIRST_YEAR, 2100) ?? defaultYear();
  if (!allowSubYear) return { year };
  const quarter = intIn(raw['quarter'], 1, 4);
  const month = quarter === undefined ? intIn(raw['month'], 1, 12) : undefined;
  return { year, quarter, month };
}

export function usePeriod(allowSubYear = true) {
  const navigate = useNavigate();
  const period = readPeriod(useSearch({ strict: false }), allowSubYear);
  const setPeriod = (next: PeriodSearch) => {
    void navigate({
      to: '.',
      search: {
        year: next.year,
        ...(next.quarter === undefined ? {} : { quarter: next.quarter }),
        ...(next.month === undefined ? {} : { month: next.month }),
      },
      replace: true,
    });
  };
  return { period, setPeriod };
}

const MONTHS = Array.from({ length: 12 }, (_, index) =>
  new Intl.DateTimeFormat('de-DE', { month: 'long' }).format(new Date(2026, index, 1)),
);

export function YearSelect({
  value,
  onChange,
}: {
  readonly value: number;
  readonly onChange: (year: number) => void;
}) {
  const last = Math.max(new Date().getFullYear(), value);
  const years = Array.from({ length: last - FIRST_YEAR + 1 }, (_, index) => last - index);
  return (
    <Select
      size="sm"
      aria-label={reportText('yearLabel')}
      options={years.map((year) => ({ value: String(year), label: String(year) }))}
      value={String(value)}
      onValueChange={(next) => {
        onChange(Number(next));
      }}
    />
  );
}

export function PeriodControls({
  period,
  onChange,
}: {
  readonly period: PeriodSearch;
  readonly onChange: (period: PeriodSearch) => void;
}) {
  const kind =
    period.quarter !== undefined ? 'quarter' : period.month !== undefined ? 'month' : 'year';
  return (
    <div className="flex flex-wrap items-center gap-2">
      <YearSelect
        value={period.year}
        onChange={(year) => {
          onChange({ ...period, year });
        }}
      />
      <SegmentedControl
        aria-label={reportText('periodLabel')}
        items={[
          { value: 'year', label: reportText('periodYear') },
          { value: 'quarter', label: reportText('periodQuarter') },
          { value: 'month', label: reportText('periodMonth') },
        ]}
        value={kind}
        onValueChange={(next) => {
          if (next === 'quarter') onChange({ year: period.year, quarter: 1 });
          else if (next === 'month') onChange({ year: period.year, month: 1 });
          else onChange({ year: period.year });
        }}
      />
      {kind === 'quarter' ? (
        <Select
          size="sm"
          aria-label={reportText('quarterLabel')}
          options={[1, 2, 3, 4].map((quarter) => ({
            value: String(quarter),
            label: reportText('quarterOption', { quarter }),
          }))}
          value={String(period.quarter ?? 1)}
          onValueChange={(next) => {
            onChange({ year: period.year, quarter: Number(next) });
          }}
        />
      ) : null}
      {kind === 'month' ? (
        <Select
          size="sm"
          aria-label={reportText('monthLabel')}
          options={MONTHS.map((label, index) => ({ value: String(index + 1), label }))}
          value={String(period.month ?? 1)}
          onValueChange={(next) => {
            onChange({ year: period.year, month: Number(next) });
          }}
        />
      ) : null}
    </div>
  );
}
