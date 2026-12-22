// Taking over data: analyse a file, dry run, import, old invoices one by one,
// start numbers, reconciliation. Every function runs in the request's transaction: a failure
// leaves nothing behind. A dry run writes nothing at all – no contact, no run, no file.
import {
  importAnalysisSchema,
  migrationEvents,
  type CsvImportKind,
  type MigrationSequenceType,
  type ImportAnalysis,
  type ImportMapping,
  type ImportReport,
  type LegacyInvoiceFields,
  type LegacyInvoiceResult,
  type MigrationSummary,
  type StartNumberState,
} from '@billjack/contracts';
import { AppError, type Ctx } from '../../kernel/index.ts';
import { createProduct, listProductKeys } from '../catalog/public.ts';
import { createContact, listContactKeys } from '../contacts/public.ts';
import {
  existingInvoiceNumbers,
  importLegacyInvoice,
  legacyNumberExists,
  legacySummary,
} from '../invoices/public.ts';
import { analyze, checkMapping, readTable } from './csv-table.ts';
import { planContacts } from './contacts-import.ts';
import { fileUnreadable } from './errors.ts';
import { planLegacy } from './legacy-import.ts';
import { setStartNumber, startNumberStates } from './numbers.ts';
import { planProducts } from './products-import.ts';
import * as repo from './repo.ts';
import { reportOf, type Planned } from './rows.ts';

export interface Upload {
  readonly bytes: Uint8Array;
  readonly name: string;
}

const RUNS_SHOWN = 20;

/** Step 1: layout, header, example lines and a proposal for the mapping. */
export function analyzeFile(upload: Upload, kind: CsvImportKind): ImportAnalysis {
  return importAnalysisSchema.parse(analyze(upload.bytes, kind));
}

async function plan(
  ctx: Ctx,
  upload: Upload,
  kind: CsvImportKind,
  mapping: ImportMapping,
): Promise<{
  readonly planned: Planned<unknown>[];
  readonly create: () => Promise<void>;
  readonly legacyRows: ImportReport['legacyRows'];
  readonly sumCents: number | null;
  readonly openSumCents: number | null;
}> {
  const table = readTable(upload.bytes, mapping.file);
  checkMapping(kind, mapping, table.header.length);
  if (kind === 'contacts') {
    const planned = planContacts(table.records, mapping, await listContactKeys(ctx));
    return {
      planned,
      legacyRows: [],
      sumCents: null,
      openSumCents: null,
      create: async () => {
        // One after the other: the contact numbers come from one range.
        for (const entry of planned) if (entry.row) await createContact(ctx, entry.row);
      },
    };
  }
  if (kind === 'products') {
    const planned = planProducts(table.records, mapping, await listProductKeys(ctx));
    return {
      planned,
      legacyRows: [],
      sumCents: null,
      openSumCents: null,
      create: async () => {
        for (const entry of planned) if (entry.row) await createProduct(ctx, entry.row);
      },
    };
  }
  // Old invoices: the file only lists them; each one is taken over with its PDF.
  const numbers = table.records
    .map((record) =>
      (mapping.fields['number'] ?? [])
        .map((c) => record.fields[c] ?? '')
        .join(' ')
        .trim(),
    )
    .filter((number) => number !== '');
  const planned = planLegacy(table.records, mapping, await existingInvoiceNumbers(ctx, numbers));
  const rows = planned.flatMap((entry) => (entry.row ? [entry.row] : []));
  return {
    planned,
    legacyRows: rows,
    sumCents: rows.reduce((sum, row) => sum + row.grossCents, 0),
    openSumCents: rows.reduce((sum, row) => sum + row.openCents, 0),
    create: () => Promise.resolve(),
  };
}

/** Step 2: what the import would do – and nothing is written. */
export async function previewImport(
  ctx: Ctx,
  upload: Upload,
  kind: CsvImportKind,
  mapping: ImportMapping,
): Promise<ImportReport> {
  const result = await plan(ctx, upload, kind, mapping);
  return reportOf(kind, result.planned, {
    dryRun: true,
    runId: null,
    openSumCents: result.openSumCents,
    legacyRows: result.legacyRows,
  });
}

/** Step 3: contacts or products; one run is recorded with its counts and its report. */
export async function runImport(
  ctx: Ctx,
  upload: Upload,
  kind: 'contacts' | 'products',
  mapping: ImportMapping,
): Promise<ImportReport> {
  const result = await plan(ctx, upload, kind, mapping);
  await result.create();
  const report = reportOf(kind, result.planned, { dryRun: false, runId: null });
  const run = await repo.insertRun(ctx, {
    kind,
    fileId: null,
    mapping,
    rowsTotal: report.totals.rows,
    createdCount: report.totals.create,
    duplicateCount: report.totals.duplicate,
    invalidCount: report.totals.invalid,
    sumCents: null,
    report: report.lines,
  });
  await ctx.emit(
    migrationEvents.ImportFinished,
    {
      runId: run.id,
      kind,
      created: report.totals.create,
      duplicates: report.totals.duplicate,
      invalid: report.totals.invalid,
    },
    {
      entity: { type: 'import_run', id: run.id },
      summary: `Datenübernahme (${kind === 'contacts' ? 'Kontakte' : 'Produkte'}) abgeschlossen`,
    },
  );
  return { ...report, runId: run.id };
}

const isPdf = (bytes: Uint8Array): boolean =>
  bytes.length > 5 && Buffer.from(bytes.subarray(0, 5)).toString('latin1') === '%PDF-';

/** One old invoice with its original PDF (or only checked, with `dryRun`). */
export async function takeOverLegacyInvoice(
  ctx: Ctx,
  upload: Upload,
  fields: LegacyInvoiceFields,
): Promise<LegacyInvoiceResult> {
  if (!isPdf(upload.bytes)) throw fileUnreadable('not_pdf');
  if (fields.openCents > fields.grossCents) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
      issues: [{ path: 'openCents', message: 'The open amount exceeds the gross amount' }],
    });
  }
  if (fields.dryRun) {
    const exists = await legacyNumberExists(ctx, fields.number);
    return { outcome: exists ? 'duplicate' : 'created', invoiceId: null, number: fields.number };
  }
  const keys =
    fields.customerNumber === undefined
      ? []
      : (await listContactKeys(ctx)).filter((key) => key.number === fields.customerNumber);
  const contact = keys[0] ? { id: keys[0].id, number: keys[0].number } : null;
  const outcome = await importLegacyInvoice(ctx, {
    number: fields.number,
    invoiceDate: fields.invoiceDate,
    serviceDate: fields.serviceDate ?? null,
    dueDate: fields.dueDate ?? null,
    grossCents: fields.grossCents,
    openCents: fields.openCents,
    recipientName: fields.recipientName,
    contact,
    customerNumber: fields.customerNumber ?? null,
    subject: fields.subject ?? null,
    pdf: { bytes: upload.bytes, name: upload.name },
  });
  const created = outcome.outcome === 'created';
  const run = await repo.insertRun(ctx, {
    kind: 'legacy_invoice',
    fileId: null,
    mapping: null,
    rowsTotal: 1,
    createdCount: created ? 1 : 0,
    duplicateCount: created ? 0 : 1,
    invalidCount: 0,
    sumCents: created ? fields.grossCents : null,
    report: [],
  });
  await ctx.emit(
    migrationEvents.ImportFinished,
    {
      runId: run.id,
      kind: 'legacy_invoice',
      created: created ? 1 : 0,
      duplicates: created ? 0 : 1,
      invalid: 0,
    },
    {
      entity: { type: 'import_run', id: run.id },
      summary: 'Datenübernahme (Rechnung) abgeschlossen',
    },
  );
  return { outcome: outcome.outcome, invoiceId: outcome.invoiceId, number: fields.number };
}

/** MIG-05 / R-NUM-05. */
export async function changeStartNumber(
  ctx: Ctx,
  type: MigrationSequenceType,
  nextValue: number,
): Promise<StartNumberState> {
  const state = await setStartNumber(ctx, type, nextValue);
  const run = await repo.insertRun(ctx, {
    kind: 'number_sequence',
    fileId: null,
    mapping: null,
    rowsTotal: 1,
    createdCount: 1,
    duplicateCount: 0,
    invalidCount: 0,
    sumCents: null,
    report: [],
  });
  await ctx.emit(
    migrationEvents.ImportFinished,
    { runId: run.id, kind: 'number_sequence', created: 1, duplicates: 0, invalid: 0 },
    {
      entity: { type: 'import_run', id: run.id },
      summary: 'Startwert eines Nummernkreises gesetzt',
    },
  );
  return state;
}

/** The reconciliation: what was taken over, the figures to compare with the old program. */
export async function summary(ctx: Ctx): Promise<MigrationSummary> {
  const legacy = await legacySummary(ctx);
  const sequences = await startNumberStates(ctx);
  const runs = await repo.listRuns(ctx, RUNS_SHOWN);
  return {
    legacy,
    sequences,
    runs: runs.map((run) => ({
      ...run,
      createdAt: run.createdAt.toISOString(),
    })),
  };
}
