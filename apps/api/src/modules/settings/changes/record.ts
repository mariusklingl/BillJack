// `recordChanges`: the one helper every area of the settings calls inside its transaction
// (SET-11, R-GOBD-10). the settings uses it for text templates, letterhead and units.
import type { SettingsArea } from '@billjack/contracts';
import type { Ctx } from '../../../kernel/index.ts';
import { insertChanges } from './repo.ts';

export interface FieldChange {
  /** Stable key of the field, e.g. `taxNumber` or `invoice.format`. */
  readonly field: string;
  /** As a person would read it; `null` = was empty. Never a secret. */
  readonly oldValue: string | null;
  readonly newValue: string | null;
}

/**
 * Writes one entry per changed field. A field whose old and new value are equal produces no
 * entry. Returns the fields that were recorded (empty when nothing changed).
 */
export async function recordChanges(
  ctx: Ctx,
  area: SettingsArea,
  changes: readonly FieldChange[],
): Promise<string[]> {
  const changed = changes.filter((change) => change.oldValue !== change.newValue);
  await insertChanges(
    ctx,
    changed.map((change) => ({ area, ...change })),
  );
  return changed.map((change) => change.field);
}

/** `{ field: { from, to } }` for the audit entry, from recorded changes. */
export function auditDiff(
  changes: readonly FieldChange[],
): Record<string, { from: unknown; to: unknown }> {
  const diff: Record<string, { from: unknown; to: unknown }> = {};
  for (const change of changes) {
    if (change.oldValue !== change.newValue) {
      diff[change.field] = { from: change.oldValue, to: change.newValue };
    }
  }
  return diff;
}
