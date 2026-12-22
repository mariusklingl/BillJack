// Number ranges (R-NUM-01…04): gapless, taken with a row lock inside the transaction that
// finalizes the record – a rollback gives the number back.
import { createHash } from 'node:crypto';
import { DEFAULT_NUMBER_SEQUENCES, kernelEvents } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { formatNumber, validateNumberFormat } from '@billjack/domain';
import { and, eq, sql } from 'drizzle-orm';
import type { Ctx, NumberingService, NumberSequenceType } from '../contract.ts';
import { AppError, forbidden, ruleViolation } from '../errors.ts';

const LABELS: Record<NumberSequenceType, string> = {
  invoice: 'Rechnungen',
  correction: 'Rechnungskorrekturen',
  contact: 'Kontakte',
  product: 'Produkte',
  offer: 'Angebote',
};

// CONTRACT-GAP: a number range has no ID of its own (key: workspace + type), but events and the
// audit log need one. The entity ID is a name-based UUID (RFC 9562 version 5) of both parts –
// stable, so the history of one range can be filtered.
const NAMESPACE = Buffer.from('6f1c2a6e5b8d4c3e9a1f0d2b7c4e8a90', 'hex');

export function numberSequenceEntityId(workspaceId: string, type: NumberSequenceType): string {
  const hash = createHash('sha1')
    .update(NAMESPACE)
    .update(`number_sequence:${workspaceId}:${type}`)
    .digest();
  hash.writeUInt8((hash.readUInt8(6) & 0x0f) | 0x50, 6);
  hash.writeUInt8((hash.readUInt8(8) & 0x3f) | 0x80, 8);
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** How many numbers in use a range steps over at once before it gives up. */
const MAX_SKIPPED_NUMBERS = 10_000;

async function lockSequence(ctx: Ctx, type: NumberSequenceType) {
  const table = schema.numberSequences;
  const [row] = await ctx.db
    .select()
    .from(table)
    .where(and(eq(table.workspaceId, ctx.workspaceId), eq(table.type, type)))
    .for('update');
  return row;
}

export interface SequenceChange {
  readonly format: string;
  readonly nextValue: number;
}

export interface NumberingAdministration extends NumberingService {
  /** Current format and next number; the default of the contract until the range is changed. */
  get(ctx: Ctx, type: NumberSequenceType): Promise<SequenceChange>;
  /**
   * Changes a range (R-NUM-04): the next number may only be raised – measured against the
   * default while the workspace has no row yet. Needs `manage`.
   * Emits `numbering.sequence_changed` when something changed.
   */
  change(ctx: Ctx, type: NumberSequenceType, change: SequenceChange): Promise<void>;
  /**
   * Sets where a range begins (R-NUM-05) – also below the default or below the current value,
   * but only while the range has handed out no number; afterwards R-NUM-04 applies. The caller
   * checks what else may carry numbers of the range (imported data). Needs `manage`.
   * Emits `numbering.sequence_changed` when something changed.
   */
  setStart(ctx: Ctx, type: NumberSequenceType, nextValue: number): Promise<void>;
}

export const numbering: NumberingAdministration = {
  async next(ctx, type, options) {
    const table = schema.numberSequences;
    // A range nobody changed has no row yet: create it with the default. Two first requests at
    // once: the second insert waits for the first transaction and does nothing; the row lock
    // below then serializes them (R-NUM-01).
    await ctx.db
      .insert(table)
      .values({ workspaceId: ctx.workspaceId, type, ...DEFAULT_NUMBER_SEQUENCES[type] })
      .onConflictDoNothing();
    const row = await lockSequence(ctx, type);
    if (!row) throw new Error(`Number range ${type} could not be created`);
    let value = row.nextValue;
    // R-NUM-03: the date variables take the date of the document, else today.
    const day = options?.date ?? ctx.clock.today();
    let formatted = formatNumber(row.format, value, day);
    // Numbers that a record carries already (taken over from another program) are stepped over.
    for (let skipped = 0; options?.isTaken && (await options.isTaken(formatted)); skipped += 1) {
      if (skipped >= MAX_SKIPPED_NUMBERS) {
        throw new Error(`Number range ${type}: no free number within ${MAX_SKIPPED_NUMBERS}`);
      }
      value += 1;
      formatted = formatNumber(row.format, value, day);
    }
    await ctx.db
      .update(table)
      .set({
        nextValue: value + 1,
        issuedCount: sql`${table.issuedCount} + 1`,
        updatedAt: ctx.clock.now(),
      })
      .where(and(eq(table.workspaceId, ctx.workspaceId), eq(table.type, type)));
    return { value, formatted };
  },

  async get(ctx, type) {
    const table = schema.numberSequences;
    const [row] = await ctx.db
      .select({ format: table.format, nextValue: table.nextValue })
      .from(table)
      .where(and(eq(table.workspaceId, ctx.workspaceId), eq(table.type, type)));
    return row ?? DEFAULT_NUMBER_SEQUENCES[type];
  },

  async change(ctx, type, change) {
    if (!ctx.can('manage')) throw forbidden();
    const problem = validateNumberFormat(change.format);
    if (problem) throw ruleViolation('R-NUM-03', `Invalid number format (${problem})`);
    if (!Number.isSafeInteger(change.nextValue) || change.nextValue < 1) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Next number must be a positive integer', {
        issues: [{ path: 'nextValue', message: 'Expected an integer >= 1' }],
      });
    }

    const row = await lockSequence(ctx, type);
    const current: SequenceChange = row ?? DEFAULT_NUMBER_SEQUENCES[type];
    if (change.nextValue < current.nextValue) {
      throw ruleViolation('R-NUM-04', 'The next number can only be raised');
    }
    if (current.format === change.format && current.nextValue === change.nextValue) return;

    const table = schema.numberSequences;
    if (row) {
      await ctx.db
        .update(table)
        .set({ format: change.format, nextValue: change.nextValue, updatedAt: ctx.clock.now() })
        .where(and(eq(table.workspaceId, ctx.workspaceId), eq(table.type, type)));
    } else {
      await ctx.db.insert(table).values({
        workspaceId: ctx.workspaceId,
        type,
        format: change.format,
        nextValue: change.nextValue,
      });
    }

    const diff: Record<string, { from: unknown; to: unknown }> = {};
    if (current.format !== change.format) {
      diff['format'] = { from: current.format, to: change.format };
    }
    if (current.nextValue !== change.nextValue) {
      diff['nextValue'] = { from: current.nextValue, to: change.nextValue };
    }
    await ctx.emit(
      kernelEvents.NumberSequenceChanged,
      { type, nextValue: change.nextValue, format: change.format },
      {
        entity: { type: 'number_sequence', id: numberSequenceEntityId(ctx.workspaceId, type) },
        summary: `Nummernkreis ${LABELS[type]} geändert`,
        diff,
      },
    );
  },

  async setStart(ctx, type, nextValue) {
    if (!ctx.can('manage')) throw forbidden();
    if (!Number.isSafeInteger(nextValue) || nextValue < 1) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Next number must be a positive integer', {
        issues: [{ path: 'nextValue', message: 'Expected an integer >= 1' }],
      });
    }
    const table = schema.numberSequences;
    await ctx.db
      .insert(table)
      .values({ workspaceId: ctx.workspaceId, type, ...DEFAULT_NUMBER_SEQUENCES[type] })
      .onConflictDoNothing();
    const row = await lockSequence(ctx, type);
    if (!row) throw new Error(`Number range ${type} could not be created`);
    if (row.issuedCount > 0 && nextValue < row.nextValue) {
      throw ruleViolation('R-NUM-04', 'The next number can only be raised');
    }
    if (row.nextValue === nextValue) return;
    await ctx.db
      .update(table)
      .set({ nextValue, updatedAt: ctx.clock.now() })
      .where(and(eq(table.workspaceId, ctx.workspaceId), eq(table.type, type)));
    await ctx.emit(
      kernelEvents.NumberSequenceChanged,
      { type, nextValue, format: row.format },
      {
        entity: { type: 'number_sequence', id: numberSequenceEntityId(ctx.workspaceId, type) },
        summary: `Startwert des Nummernkreises ${LABELS[type]} gesetzt`,
        diff: { nextValue: { from: row.nextValue, to: nextValue } },
      },
    );
  },
};
