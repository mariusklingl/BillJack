// The calls of the data takeover: one function per route, answers checked
// against the contract. Files are only ever sent, never kept by the interface. A change refreshes
// the reconciliation and what it touches (contacts, products, invoices, numbers).
import {
  importAnalysisSchema,
  importReportSchema,
  legacyInvoiceResultSchema,
  migrationFileUnreadableDetailsSchema,
  migrationSummarySchema,
  startNumberStateSchema,
  type CsvImportKind,
  type ImportAnalysis,
  type ImportMapping,
  type ImportReport,
  type LegacyInvoiceResult,
  type LegacyInvoiceRow,
  type MigrationSequenceType,
  type StartNumberState,
} from '@billjack/contracts';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { isApiError, readJson, useApiClient, type ApiClient } from '../../api/index.ts';

export const MIGRATION_KEY = ['migration'] as const;
/** Lists that a takeover changes (their query keys). */
const TOUCHED = [['contacts'], ['products'], ['invoices'], ['dashboard'], ['settings']] as const;

export function summaryOptions(client: ApiClient) {
  return queryOptions({
    queryKey: [...MIGRATION_KEY, 'summary'] as const,
    queryFn: async () =>
      readJson(await client.api.v1.migration.summary.$get(), migrationSummarySchema),
  });
}

/** The reason of a `MIGRATION_FILE_UNREADABLE`, if the error is one. */
export function unreadableReason(error: unknown): string | null {
  if (!isApiError(error) || error.code !== 'MIGRATION_FILE_UNREADABLE') return null;
  const parsed = migrationFileUnreadableDetailsSchema.safeParse(error.details);
  return parsed.success ? parsed.data.reason : null;
}

export function useAnalyze() {
  const client = useApiClient();
  return useMutation({
    mutationFn: async (input: { file: File; kind: CsvImportKind }): Promise<ImportAnalysis> =>
      readJson(
        await client.api.v1.migration.analyze.$post({
          form: { file: input.file, kind: input.kind },
        }),
        importAnalysisSchema,
      ),
  });
}

export function usePreview() {
  const client = useApiClient();
  return useMutation({
    mutationFn: async (input: {
      file: File;
      kind: CsvImportKind;
      mapping: ImportMapping;
    }): Promise<ImportReport> =>
      readJson(
        await client.api.v1.migration.preview.$post({
          form: { file: input.file, kind: input.kind, mapping: JSON.stringify(input.mapping) },
        }),
        importReportSchema,
      ),
  });
}

export function useImport() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      file: File;
      kind: 'contacts' | 'products';
      mapping: ImportMapping;
    }): Promise<ImportReport> =>
      readJson(
        await client.api.v1.migration.import.$post({
          form: { file: input.file, kind: input.kind, mapping: JSON.stringify(input.mapping) },
        }),
        importReportSchema,
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: MIGRATION_KEY });
      await Promise.all(TOUCHED.map((key) => queryClient.invalidateQueries({ queryKey: key })));
    },
  });
}

/** One old invoice with its PDF – the screen sends them one after the other. */
export function useLegacyInvoice() {
  const client = useApiClient();
  return useMutation({
    mutationFn: async (input: { row: LegacyInvoiceRow; pdf: File }): Promise<LegacyInvoiceResult> =>
      readJson(
        await client.api.v1.migration['legacy-invoices'].$post({
          form: {
            file: input.pdf,
            dryRun: 'false',
            number: input.row.number,
            invoiceDate: input.row.invoiceDate,
            ...(input.row.serviceDate === null ? {} : { serviceDate: input.row.serviceDate }),
            ...(input.row.dueDate === null ? {} : { dueDate: input.row.dueDate }),
            grossCents: String(input.row.grossCents),
            openCents: String(input.row.openCents),
            recipientName: input.row.recipientName ?? '',
            ...(input.row.customerNumber === null
              ? {}
              : { customerNumber: input.row.customerNumber }),
            ...(input.row.subject === null ? {} : { subject: input.row.subject }),
          },
        }),
        legacyInvoiceResultSchema,
      ),
  });
}

export function useRefreshAfterLegacy() {
  const queryClient = useQueryClient();
  return async () => {
    await queryClient.invalidateQueries({ queryKey: MIGRATION_KEY });
    await Promise.all(TOUCHED.map((key) => queryClient.invalidateQueries({ queryKey: key })));
  };
}

export function useSetStartNumber() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      type: MigrationSequenceType;
      nextValue: number;
    }): Promise<StartNumberState> =>
      readJson(
        await client.api.v1.migration['number-sequences'].$post({ json: input }),
        startNumberStateSchema,
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: MIGRATION_KEY });
      await queryClient.invalidateQueries({ queryKey: ['settings'] });
    },
  });
}
