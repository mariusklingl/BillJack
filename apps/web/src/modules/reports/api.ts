// The calls of the reports module: one function per route, answers checked against the contract.
// Closing a year invalidates everything (the year is locked for every module).
import {
  euerEntriesResponseSchema,
  euerReportSchema,
  euerSnapshotSchema,
  reportYearNotClosableDetailsSchema,
  yearEndCheckSchema,
  type EuerSnapshot,
  type YearEndCheckCode,
} from '@billjack/contracts';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, readJson, useApiClient, type ApiClient } from '../../api/index.ts';

export const REPORTS_KEY = ['reports'] as const;

export type PeriodSearch = {
  readonly year: number;
  readonly quarter?: number | undefined;
  readonly month?: number | undefined;
};

const periodQuery = (period: PeriodSearch) => ({
  year: String(period.year),
  ...(period.quarter === undefined ? {} : { quarter: period.quarter }),
  ...(period.month === undefined ? {} : { month: period.month }),
});

export function euerOptions(client: ApiClient, period: PeriodSearch) {
  return queryOptions({
    queryKey: [...REPORTS_KEY, 'euer', period.year, period.quarter, period.month] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.reports.euer.$get({ query: periodQuery(period) }),
        euerReportSchema,
      ),
  });
}

/** The entries of a line, or of "not assigned" (`lineNo` null). */
export function entriesOptions(client: ApiClient, period: PeriodSearch, lineNo: number | null) {
  return queryOptions({
    queryKey: [
      ...REPORTS_KEY,
      'entries',
      period.year,
      period.quarter,
      period.month,
      lineNo,
    ] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.reports.euer.entries.$get({
          query: {
            ...periodQuery(period),
            ...(lineNo === null ? { bucket: 'unassigned' as const } : { lineNo }),
          },
        }),
        euerEntriesResponseSchema,
      ),
  });
}

export function yearEndOptions(client: ApiClient, year: number) {
  return queryOptions({
    queryKey: [...REPORTS_KEY, 'year-end', year] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.reports['year-end'][':year'].$get({ param: { year: String(year) } }),
        yearEndCheckSchema,
      ),
  });
}

/** Addresses of downloads (relative: the cookie of the same origin travels with them). */
export function euerPdfPath(client: ApiClient, period: PeriodSearch): string {
  const url = client.api.v1.reports.euer.pdf.$url({ query: periodQuery(period) });
  return `${url.pathname}${url.search}`;
}

export function euerCsvPath(client: ApiClient, period: PeriodSearch): string {
  const url = client.api.v1.reports.euer.csv.$url({ query: periodQuery(period) });
  return `${url.pathname}${url.search}`;
}

export function snapshotPdfPath(client: ApiClient, year: number): string {
  const url = client.api.v1.reports.snapshots[':year'].pdf.$url({
    param: { year: String(year) },
  });
  return url.pathname;
}

export type CloseRefusal =
  | { readonly kind: 'blockers'; readonly blockers: readonly YearEndCheckCode[] }
  | { readonly kind: 'closed' }
  | { readonly kind: 'pdf' }
  | { readonly kind: 'other' };

export function closeRefusalOf(error: unknown): CloseRefusal {
  if (!(error instanceof ApiError)) return { kind: 'other' };
  switch (error.code) {
    case 'REPORT_YEAR_NOT_CLOSABLE': {
      const details = reportYearNotClosableDetailsSchema.safeParse(error.details);
      return details.success
        ? { kind: 'blockers', blockers: details.data.blockers }
        : { kind: 'other' };
    }
    case 'REPORT_YEAR_ALREADY_CLOSED':
      return { kind: 'closed' };
    case 'REPORT_PDF_FAILED':
      return { kind: 'pdf' };
    default:
      return { kind: 'other' };
  }
}

/** `POST /reports/year-end/:year/close` – the year typed in again. */
export function useCloseYear() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (year: number): Promise<EuerSnapshot> =>
      readJson(
        await client.api.v1.reports['year-end'][':year'].close.$post({
          param: { year: String(year) },
          json: { confirmYear: year },
        }),
        euerSnapshotSchema,
      ),
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
