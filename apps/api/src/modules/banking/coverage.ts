// Statement coverage of the bank accounts (R-BANK-07): which days the imports
// cover, where a stretch is missing, and the confirmation "no movements in this period". A gap is
// a hint, never a lock. Reading writes nothing; a confirmation or its withdrawal is a row of its
// own (append-only), with an event and an audit entry in the same transaction.
import {
  bankingEvents,
  type AccountCoverage,
  type CoverageConfirmation,
  type CoverageQuery,
  type CoverageResponse,
  type CreateCoverageConfirmationRequest,
} from '@billjack/contracts';
import {
  coverageGapsOfYear,
  findCoverageGaps,
  germanDate,
  type CoverageReport,
} from '@billjack/domain';
import { notFound, type Ctx } from '../../kernel/index.ts';
import * as settings from '../settings/public.ts';
import { bankError, invalidField, isUniqueViolation } from './errors.ts';
import * as repo from './repo.ts';

/** The account of a coverage reading: its name and the report of the domain. */
export interface AccountReport {
  readonly account: repo.AccountRow;
  readonly report: CoverageReport;
}

export interface CoverageReading {
  readonly today: string;
  readonly gapDays: number;
  readonly staleDays: number;
  readonly accounts: readonly AccountReport[];
}

/**
 * The coverage of every active bank account (cash box and „Privat bezahlt“ have no statements,
 * archived accounts are left out). Reads only – it creates nothing, not even the built-in accounts.
 */
export async function readCoverage(ctx: Ctx, accountId?: string): Promise<CoverageReading> {
  const { gapDays, staleDays } = await settings.getCoverageSettings(ctx);
  const today = ctx.clock.today();
  const rows = (await repo.listAccountRows(ctx, false)).filter((row) => row.kind === 'bank');
  const wanted = accountId === undefined ? rows : rows.filter((row) => row.id === accountId);
  if (accountId !== undefined && wanted.length === 0) throw notFound('Account');
  const periods = await repo.importPeriodsByAccount(ctx);
  const confirmations = await repo.coverageRows(ctx);
  return {
    today,
    gapDays,
    staleDays,
    accounts: wanted.map((account) => ({
      account,
      report: findCoverageGaps({
        imports: periods.get(account.id) ?? [],
        confirmations: confirmations
          .filter((row) => row.accountId === account.id)
          .map((row) => ({
            id: row.id,
            from: row.fromDate,
            to: row.toDate,
            kind: row.kind,
            withdrawsId: row.withdrawsId,
          })),
        today,
        gapDays,
        staleDays,
      }),
    })),
  };
}

function toAccountCoverage(
  { account, report }: AccountReport,
  createdAt: ReadonlyMap<string, string>,
): AccountCoverage {
  return {
    accountId: account.id,
    name: account.name,
    hasImports: report.hasImports,
    covered: report.covered.map((range) => ({ from: range.from, to: range.to })),
    confirmed: report.confirmed.map((range) => ({
      id: range.id,
      from: range.from,
      to: range.to,
      createdAt: createdAt.get(range.id) ?? new Date(0).toISOString(),
    })),
    gaps: report.gaps.map((gap) => ({ from: gap.from, to: gap.to, days: gap.days })),
    incomplete: report.incomplete.map((range) => ({
      importId: range.importId,
      from: range.from,
      to: range.to,
      rowsInvalid: range.rowsInvalid,
    })),
    lastCoveredDay: report.lastCoveredDay,
    daysSinceLastCovered: report.daysSinceLastCovered,
    stale: report.stale,
  };
}

/** `GET /coverage` */
export async function coverageResponse(ctx: Ctx, query: CoverageQuery): Promise<CoverageResponse> {
  const reading = await readCoverage(ctx, query.accountId);
  const createdAt = new Map(
    (await repo.coverageRows(ctx)).map((row) => [row.id, row.createdAt.toISOString()]),
  );
  return {
    today: reading.today,
    gapDays: reading.gapDays,
    staleImportDays: reading.staleDays,
    accounts: reading.accounts.map((entry) => toAccountCoverage(entry, createdAt)),
  };
}

export function toConfirmation(row: repo.CoverageRow): CoverageConfirmation {
  return {
    id: row.id,
    accountId: row.accountId,
    from: row.fromDate,
    to: row.toDate,
    kind: row.kind,
    withdrawsId: row.withdrawsId,
    createdAt: row.createdAt.toISOString(),
  };
}

const range = (from: string, to: string): string =>
  from === to ? germanDate(from) : `${germanDate(from)}–${germanDate(to)}`;

/** `POST /coverage/confirmations` – "no movements from … to …". */
export async function confirmCoverage(
  ctx: Ctx,
  input: CreateCoverageConfirmationRequest,
): Promise<CoverageConfirmation> {
  // The account is locked like for an import: a confirmation and an import never interleave.
  const account = await repo.findAccount(ctx, input.accountId, { lock: true });
  if (!account) throw notFound('Account');
  if (account.archivedAt !== null) {
    throw bankError(409, 'BANK_ACCOUNT_ARCHIVED', 'The account is archived');
  }
  if (account.kind !== 'bank') {
    throw bankError(409, 'BANK_ACCOUNT_NOT_IMPORTABLE', 'Only bank accounts have statements');
  }
  if (input.to > ctx.clock.today()) {
    throw invalidField('to', 'The stretch cannot end in the future');
  }
  if (await repo.hasMovementsBetween(ctx, account.id, input.from, input.to)) {
    throw bankError(
      409,
      'BANK_COVERAGE_HAS_MOVEMENTS',
      'The account has movements in this stretch',
    );
  }
  const row = await repo.insertCoverageRow(ctx, {
    accountId: account.id,
    fromDate: input.from,
    toDate: input.to,
    kind: 'confirmed',
    withdrawsId: null,
  });
  await ctx.emit(
    bankingEvents.CoverageConfirmed,
    { confirmationId: row.id, accountId: account.id, from: input.from, to: input.to },
    {
      entity: { type: 'payment_account', id: account.id },
      summary: `Keine Bewegungen auf „${account.name}“ vom ${range(input.from, input.to)} bestätigt`,
    },
  );
  return toConfirmation(row);
}

/** `POST /coverage/confirmations/:id/withdraw` – takes a confirmation back (a row of its own). */
export async function withdrawCoverage(ctx: Ctx, id: string): Promise<CoverageConfirmation> {
  const found = await repo.findCoverageRow(ctx, id);
  if (!found) throw notFound('Confirmation');
  // The account is locked like for a confirmation (the row itself cannot be: nobody may update
  // it): two withdrawals of one confirmation run one after the other, the second sees the first.
  const account = await repo.findAccount(ctx, found.accountId, { lock: true });
  if (!account) throw notFound('Confirmation');
  const confirmation = found;
  if (confirmation.kind !== 'confirmed') {
    throw bankError(409, 'BANK_COVERAGE_NOT_CONFIRMATION', 'Only a confirmation can be taken back');
  }
  if ((await repo.findWithdrawalOf(ctx, confirmation.id)) !== null) {
    throw bankError(
      409,
      'BANK_COVERAGE_ALREADY_WITHDRAWN',
      'The confirmation was taken back already',
    );
  }
  let row: repo.CoverageRow;
  try {
    row = await repo.insertCoverageRow(ctx, {
      accountId: confirmation.accountId,
      fromDate: confirmation.fromDate,
      toDate: confirmation.toDate,
      kind: 'withdrawn',
      withdrawsId: confirmation.id,
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw bankError(
        409,
        'BANK_COVERAGE_ALREADY_WITHDRAWN',
        'The confirmation was taken back already',
      );
    }
    throw error;
  }
  await ctx.emit(
    bankingEvents.CoverageWithdrawn,
    {
      confirmationId: row.id,
      withdrawsId: confirmation.id,
      accountId: confirmation.accountId,
      from: confirmation.fromDate,
      to: confirmation.toDate,
    },
    {
      entity: { type: 'payment_account', id: confirmation.accountId },
      summary: `Bestätigung „keine Bewegungen“ auf „${account.name}“ vom ${range(confirmation.fromDate, confirmation.toDate)} zurückgenommen`,
    },
  );
  return toConfirmation(row);
}

/**
 * The hint of the year-end check (R-BANK-07): how many stretches without statement the active
 * bank accounts have in the year – gaps that touch it, and a missing end of a finished year. A
 * hint, never a blocker; reading only.
 */
export async function yearEndHintCount(ctx: Ctx, year: number): Promise<number> {
  const reading = await readCoverage(ctx);
  return reading.accounts.reduce(
    (sum, { report }) =>
      sum + coverageGapsOfYear(report, year, reading.gapDays, reading.today).length,
    0,
  );
}
