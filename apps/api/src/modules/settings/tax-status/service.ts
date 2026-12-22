// Tax status as a time series (SET-16, R-KU-03, R-GOBD-10). Entries are only added; a
// wrong entry is corrected by a later one with the same start (the later recorded counts).
import {
  settingsEvents,
  type createTaxStatusPeriodRequestSchema,
  type TaxStatusPeriod,
} from '@billjack/contracts';
import { taxStatusAt, withValidity } from '@billjack/domain';
import type { z } from 'zod';
import { AppError, type Ctx } from '../../../kernel/index.ts';
import { auditDiff, recordChanges, type FieldChange } from '../changes/record.ts';
import { insertPeriod, listPeriods, type TaxPeriodRow } from './repo.ts';

type CreateInput = z.output<typeof createTaxStatusPeriodRequestSchema>;

const REGIME_TEXT = {
  small_business: 'Kleinunternehmerregelung (§ 19 UStG)',
  standard: 'Regelbesteuerung',
} as const;
const INCOME_TEXT = { trade: 'Gewerbebetrieb', freelance: 'Selbständige Arbeit' } as const;

/** `2028-01-01` → `01.01.2028` */
const germanDate = (iso: string): string => iso.split('-').reverse().join('.');

function toPeriod(
  row: TaxPeriodRow & { validTo: string | null; superseded: boolean },
): TaxStatusPeriod {
  return {
    id: row.id,
    validFrom: row.validFrom,
    validTo: row.validTo,
    regime: row.regime,
    isFoundingYear: row.isFoundingYear,
    incomeType: row.incomeType,
    reason: row.reason,
    superseded: row.superseded,
    createdAt: row.createdAt.toISOString(),
    createdByName: row.createdByName,
  };
}

/** The entry in force on a day (R-KU-03), or `null` when none applies yet. */
export async function currentTaxStatus(ctx: Ctx, date: string): Promise<TaxPeriodRow | null> {
  return taxStatusAt(await listPeriods(ctx), date);
}

export async function getTaxStatus(
  ctx: Ctx,
  today: string = ctx.clock.today(),
): Promise<{ current: TaxStatusPeriod | null; periods: TaxStatusPeriod[] }> {
  const periods = withValidity(await listPeriods(ctx)).map(toPeriod);
  const inForce = taxStatusAt(periods, today);
  return { current: inForce, periods };
}

export async function createTaxStatusPeriod(
  ctx: Ctx,
  input: CreateInput,
): Promise<TaxStatusPeriod> {
  if (input.regime === 'standard') {
    throw new AppError(422, 'TAX_REGIME_NOT_AVAILABLE', 'Standard taxation is not available yet', {
      issues: [{ path: 'regime', message: 'Not available yet' }],
    });
  }
  const existing = await listPeriods(ctx);
  const replaced = taxStatusAt(existing, input.validFrom);
  const id = await insertPeriod(
    ctx,
    input,
    existing.map((row) => row.id),
  );

  const changes: FieldChange[] = [
    {
      field: 'validFrom',
      oldValue: replaced ? germanDate(replaced.validFrom) : null,
      newValue: germanDate(input.validFrom),
    },
    {
      field: 'regime',
      oldValue: replaced ? REGIME_TEXT[replaced.regime] : null,
      newValue: REGIME_TEXT[input.regime],
    },
    {
      field: 'isFoundingYear',
      oldValue: replaced ? (replaced.isFoundingYear ? 'Ja' : 'Nein') : null,
      newValue: input.isFoundingYear ? 'Ja' : 'Nein',
    },
    {
      field: 'incomeType',
      oldValue: replaced ? INCOME_TEXT[replaced.incomeType] : null,
      newValue: INCOME_TEXT[input.incomeType],
    },
    // The reason is new with every entry, so a save always leaves at least this one record.
    { field: 'reason', oldValue: null, newValue: input.reason },
  ];
  await recordChanges(ctx, 'tax_status', changes);
  await ctx.emit(
    settingsEvents.TaxStatusChanged,
    { periodId: id, validFrom: input.validFrom, regime: input.regime },
    {
      entity: { type: 'tax_status_period', id },
      summary: `Steuerstatus ab ${germanDate(input.validFrom)} erfasst`,
      diff: auditDiff(changes),
    },
  );
  const created = withValidity(await listPeriods(ctx)).find((row) => row.id === id);
  if (!created) throw new Error('tax status period not found after insert');
  return toPeriod(created);
}
