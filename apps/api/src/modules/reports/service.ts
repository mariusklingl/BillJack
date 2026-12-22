// Year-end check, closing and the snapshots of closed years (RPT-06, RPT-07, R-EUR-07), the
// ELSTER help as CSV (RPT-05) and the reverse-charge overview (R-KU-09).
//
// Closing a year, in one transaction: serialize closings of the year → refuse a second closing →
// refuse while the check has blockers → lock the year through the allocation module (no new
// allocation in it from then on) → compute the EÜR → render and store the PDF → store the
// snapshot with the SHA-256 of its values → `report.year_closed`. A closed year is never
// opened again. It closes on 11.01. of the next year at the earliest, after the window of the
// ten-day rule (R-EUR-06): a recurring payment of 22.12. – 10.01. may still belong to it.
import { createHash } from 'node:crypto';
import {
  reportEvents,
  type EuerReport,
  type EuerSnapshot,
  type ReverseChargeOverview,
  type YearEndCheck,
  type YearEndCheckCode,
  type YearEndCheckItem,
} from '@billjack/contracts';
import {
  euerFilingDeadline,
  reportPeriodOf,
  reverseChargeDeadline,
  yearChangeWindow,
  yearClosableFrom,
} from '@billjack/domain';
import type { RenderEuerPdf } from '@billjack/pdf';
import { sql } from 'drizzle-orm';
import { AppError, csvCell, files, type Ctx } from '../../kernel/index.ts';
import * as allocation from '../allocation/public.ts';
import * as invoices from '../invoices/public.ts';
import * as receipts from '../receipts/public.ts';
import * as settings from '../settings/public.ts';
import { invalidField, pdfFailed, yearAlreadyClosed, yearNotClosable } from './errors.ts';
import { computeEuer, euerReport, snapshotPayload, type SchemaFor } from './euer.ts';
import { nonCashPending } from './non-cash.ts';
import { yearEndHintCounts } from './year-end-hints.ts';
import * as repo from './repo.ts';

export interface ReportsDeps {
  readonly renderPdf: RenderEuerPdf;
  /** `euerSchemaFor` of the domain; tests pass a schema marked as compared (R-EUR-02). */
  readonly schemaFor: SchemaFor;
}

// ── year-end check ─────────────────────────────────────────────────────────────────────────

const BLOCKERS: ReadonlySet<YearEndCheckCode> = new Set([
  'year_not_over',
  'ten_day_window_open',
  'schema_unverified',
  'unallocated_transactions',
  'drafts',
  'unassigned_categories',
  'inconsistencies',
  'depreciation_pending',
]);

const item = (code: YearEndCheckCode, count: number, appliedCount = 0): YearEndCheckItem => ({
  code,
  severity: BLOCKERS.has(code) ? 'blocker' : 'hint',
  done: count === 0,
  count,
  appliedCount,
});

/**
 * Finalized receipts of the year, to be paid by bank, with an open amount. A hint, no blocker:
 * an unpaid receipt belongs to the year it is paid in (§ 11 EStG), and a
 * payment that did flow is caught by the blocker for bank lines without allocation.
 */
async function unpaidBankReceipts(ctx: Ctx, year: number): Promise<number> {
  const prefix = `${String(year)}-`;
  let count = 0;
  for (const open of await receipts.listOpenReceipts(ctx)) {
    if (open.receiptDate === null || !open.receiptDate.startsWith(prefix)) continue;
    const receipt = await receipts.getReceipt(ctx, open.id);
    if (receipt?.paymentMethod === 'bank') count += 1;
  }
  return count;
}

/** R-EUR-06: payments around the turn of the year – moved by the rule, and the others. */
async function yearChangePayments(
  ctx: Ctx,
  year: number,
): Promise<{ applied: number; toLookAt: number }> {
  const applied = new Set<string>();
  const others = new Set<string>();
  for (const part of await allocation.listRecognizedParts(ctx, yearChangeWindow(year))) {
    if (part.allocationId === null) continue;
    (part.tenDayRule ? applied : others).add(part.allocationId);
  }
  return { applied: applied.size, toLookAt: others.size };
}

/** `GET /reports/year-end/:year` – reads only. */
export async function yearEndCheck(
  ctx: Ctx,
  year: number,
  schemaFor?: SchemaFor,
): Promise<YearEndCheck> {
  const period = reportPeriodOf({ year });
  const live = await computeEuer(ctx, { year }, schemaFor);
  const drafts =
    (await invoices.countDraftsDated(ctx, period)) + (await receipts.countDraftsDated(ctx, period));
  const unpaid = await unpaidBankReceipts(ctx, year);
  const inconsistencies = (await allocation.findInconsistencies(ctx)).length;
  const turn = await yearChangePayments(ctx, year);
  const { schema } = live.report;
  const items = [
    item('year_not_over', ctx.clock.today() > period.to ? 0 : 1),
    item('ten_day_window_open', ctx.clock.today() >= yearClosableFrom(year) ? 0 : 1),
    item('schema_unverified', schema.verified && !schema.fallback ? 0 : 1),
    item('unallocated_transactions', live.report.unallocatedTransactions),
    item('drafts', drafts),
    item('unpaid_bank_receipts', unpaid),
    item('unassigned_categories', live.report.unassigned.bookingCount),
    item('inconsistencies', inconsistencies),
    item('year_change_payments', turn.toLookAt, turn.applied),
    item('gifts_without_recipient', live.calculation.giftsWithoutRecipient),
    item('depreciation_pending', await nonCashPending(ctx, year)),
    // Hints of other modules: whatever they count, they never block.
    ...[...(await yearEndHintCounts(ctx, year))].map(([code, count]) => ({
      ...item(code, count),
      severity: 'hint' as const,
    })),
  ];
  const stored = await repo.findSnapshot(ctx, year);
  const report = stored ? await euerReport(ctx, { year }, schemaFor) : live.report;
  const lock = live.report.lock;
  return {
    taxYear: year,
    closable:
      lock === null &&
      stored === null &&
      items.every((entry) => entry.severity === 'hint' || entry.done),
    items,
    totals: report.totals,
    deadline: euerFilingDeadline(year),
    lock,
    snapshot: stored ? { id: stored.id, generatedAt: stored.generatedAt.toISOString() } : null,
  };
}

// ── closing ────────────────────────────────────────────────────────────────────────────────

/** JSON with sorted keys – the same values always give the same text and hash. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, inner]) => inner !== undefined)
      .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, inner]) => `${JSON.stringify(key)}:${canonicalJson(inner)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

async function companyName(ctx: Ctx, day: string): Promise<string> {
  try {
    return (await settings.getIssuerSnapshot(ctx, day)).name;
  } catch (error) {
    // Incomplete company data does not stop the closing; the PDF goes without a name.
    if (error instanceof AppError && error.code === 'COMPANY_INCOMPLETE') return '';
    throw error;
  }
}

async function snapshotView(ctx: Ctx, row: repo.SnapshotRow): Promise<EuerSnapshot> {
  const payload = await snapshotPayload(ctx, row.taxYear);
  const { ref } = await files.read(ctx, row.pdfFileId);
  return {
    id: row.id,
    taxYear: row.taxYear,
    generatedAt: row.generatedAt.toISOString(),
    payloadSha256: row.payloadSha256,
    pdf: ref,
    totals: payload?.report.totals ?? {
      incomeCents: 0,
      expenseCents: 0,
      profitCents: 0,
      withdrawalsCents: 0,
      depositsCents: 0,
    },
  };
}

/** `POST /reports/year-end/:year/close` (`manage`). */
export async function closeYear(
  ctx: Ctx,
  deps: ReportsDeps,
  year: number,
  confirmYear: number,
): Promise<EuerSnapshot> {
  if (confirmYear !== year) {
    throw invalidField('confirmYear', 'Type the year to be closed');
  }
  // Two closings of the same year wait for each other; the second sees the first's snapshot.
  await ctx.db.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`billjack.reports.close:${ctx.workspaceId}:${String(year)}`}, 0))`,
  );
  if (await repo.findSnapshot(ctx, year)) throw yearAlreadyClosed(year);

  const check = await yearEndCheck(ctx, year, deps.schemaFor);
  const blockers = check.items
    .filter((entry) => entry.severity === 'blocker' && !entry.done)
    .map((entry) => entry.code);
  if (blockers.length > 0) throw yearNotClosable(blockers);

  await allocation.lockYear(ctx, year);
  const lock = (await allocation.listYearLocks(ctx)).find((entry) => entry.taxYear === year);
  const live = await computeEuer(ctx, { year }, deps.schemaFor);
  const report: EuerReport = {
    ...live.report,
    source: 'snapshot',
    lock: lock ? { lockedAt: lock.lockedAt } : null,
  };
  const payload = { version: 1 as const, report, entries: live.calculation.entries };
  const payloadSha256 = createHash('sha256').update(canonicalJson(payload)).digest('hex');

  const generatedAt = ctx.clock.now();
  const today = ctx.clock.today();
  let bytes: Uint8Array;
  try {
    bytes = await deps.renderPdf({
      report,
      companyName: await companyName(ctx, today),
      asOf: generatedAt.toISOString(),
      closed: true,
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    // The renderer's message may quote the report; it is neither logged nor returned.
    throw pdfFailed();
  }
  const pdf = await files.store(ctx, {
    bytes,
    originalName: `EÜR ${String(year)}.pdf`,
    allowedMimeTypes: ['application/pdf'],
  });
  // R-GOBD-04: ten years from the end of the calendar year of the closing.
  const retainYear = Math.max(Number(today.slice(0, 4)), year) + 10;
  const row = await repo.insertSnapshot(ctx, {
    taxYear: year,
    generatedAt,
    payload,
    payloadSha256,
    pdfFileId: pdf.id,
    note: null,
    createdBy: ctx.actor.kind === 'job' ? null : ctx.actor.userId,
    retentionClass: 'euer',
    retainUntil: `${String(retainYear)}-12-31`,
  });
  await ctx.emit(
    reportEvents.YearClosed,
    {
      snapshotId: row.id,
      taxYear: year,
      incomeCents: report.totals.incomeCents,
      expenseCents: report.totals.expenseCents,
      profitCents: report.totals.profitCents,
    },
    {
      entity: { type: 'euer_snapshot', id: row.id },
      summary: `EÜR ${String(year)} abgeschlossen`,
    },
  );
  return snapshotView(ctx, row);
}

export async function listSnapshots(ctx: Ctx): Promise<EuerSnapshot[]> {
  const views: EuerSnapshot[] = [];
  for (const row of await repo.listSnapshots(ctx)) views.push(await snapshotView(ctx, row));
  return views;
}

/** The stored PDF of a closed year; `null` when the year is not closed. */
export async function snapshotPdf(ctx: Ctx, year: number) {
  const row = await repo.findSnapshot(ctx, year);
  return row ? files.read(ctx, row.pdfFileId) : null;
}

/** A PDF of the EÜR as it stands now (not stored); a closed year: its stored PDF. */
export async function euerPdf(
  ctx: Ctx,
  deps: ReportsDeps,
  query: { year: number; quarter?: number | undefined; month?: number | undefined },
): Promise<{ bytes: Uint8Array; name: string }> {
  const whole = query.quarter === undefined && query.month === undefined;
  if (whole) {
    const stored = await snapshotPdf(ctx, query.year);
    if (stored) return { bytes: stored.bytes, name: stored.ref.name };
  }
  const report = await euerReport(ctx, query, deps.schemaFor);
  const today = ctx.clock.today();
  try {
    const bytes = await deps.renderPdf({
      report,
      companyName: await companyName(ctx, today),
      asOf: ctx.clock.now().toISOString(),
      closed: false,
    });
    return { bytes, name: `EÜR ${periodLabel(report)} vorläufig.pdf` };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw pdfFailed();
  }
}

function periodLabel(report: EuerReport): string {
  const month = Number(report.period.from.slice(5, 7));
  if (report.period.kind === 'quarter') {
    return `${String(report.taxYear)} Q${String(Math.floor((month - 1) / 3) + 1)}`;
  }
  if (report.period.kind === 'month') return report.period.from.slice(0, 7);
  return String(report.taxYear);
}

// ── ELSTER help as CSV ─────────────────────────────────────────────────────────────────────

/** Cents as ELSTER takes them: comma, no thousands separator, no currency (`1234,56`). */
export function elsterAmount(cents: number): string {
  const absolute = Math.abs(cents);
  const value = `${String(Math.trunc(absolute / 100))},${String(absolute % 100).padStart(2, '0')}`;
  return cents < 0 ? `-${value}` : value;
}

/** `GET /reports/euer/csv`: Zeile; Kennzahl; Bezeichnung; Wert – one line per row with a value. */
export async function euerCsv(
  ctx: Ctx,
  deps: ReportsDeps,
  query: { year: number; quarter?: number | undefined; month?: number | undefined },
): Promise<{ text: string; name: string }> {
  const report = await euerReport(ctx, query, deps.schemaFor);
  const rows = [
    ['Zeile', 'Kennzahl', 'Bezeichnung', 'Wert'],
    ...report.elster.map((row) => [
      String(row.lineNo),
      row.kennzahl ?? '',
      row.label,
      // A negative amount would start with "-": as a value it is meant, not a formula.
      elsterAmount(row.valueCents),
    ]),
  ];
  const text = rows
    .map((cells, index) =>
      cells
        .map((cell, column) =>
          index > 0 && column === 3 && /^-\d/u.test(cell) ? cell : csvCell(cell),
        )
        .join(';'),
    )
    .join('\r\n');
  return { text: `\ufeff${text}\r\n`, name: `EÜR ${periodLabel(report)} ELSTER.csv` };
}

// ── reverse charge (R-KU-09) ───────────────────────────────────────────────────────────────

export async function reverseChargeOverview(
  ctx: Ctx,
  year: number,
): Promise<ReverseChargeOverview> {
  const byQuarter = new Map<
    string,
    {
      baseCents: number;
      taxCents: number;
      receiptCount: number;
      cancelledCount: number;
      cancelledTaxCents: number;
    }
  >();
  const quarterOf = (period: string) => {
    const found = byQuarter.get(period);
    if (found) return found;
    const created = {
      baseCents: 0,
      taxCents: 0,
      receiptCount: 0,
      cancelledCount: 0,
      cancelledTaxCents: 0,
    };
    byQuarter.set(period, created);
    return created;
  };
  for (const row of await receipts.listReverseChargeOfYear(ctx, year)) {
    const sum = quarterOf(row.period);
    sum.baseCents += row.baseCents;
    sum.taxCents += row.taxCents;
    sum.receiptCount += 1;
  }
  // R-KU-09: cancelled receipts are named, not dropped silently.
  for (const row of await receipts.listCancelledReverseChargeOfYear(ctx, year)) {
    const sum = quarterOf(row.period);
    sum.cancelledCount += 1;
    sum.cancelledTaxCents += row.taxCents;
  }
  const quarters = [...byQuarter.entries()]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([period, sum]) => ({ period, ...sum, deadline: reverseChargeDeadline(period) }));
  return {
    taxYear: year,
    quarters,
    baseCents: quarters.reduce((total, quarter) => total + quarter.baseCents, 0),
    taxCents: quarters.reduce((total, quarter) => total + quarter.taxCents, 0),
  };
}
