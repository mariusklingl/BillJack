// The units of line items and products (SET-07). The whole list is saved at once in its new
// order. Positions store the label as text, so removing a unit changes no document or product.
import { settingsEvents, type replaceUnitsRequestSchema, type Unit } from '@billjack/contracts';
import type { z } from 'zod';
import { notFound, type Ctx } from '../../../kernel/index.ts';
import { ensureDefaults } from '../defaults/service.ts';
import { auditDiff, recordChanges, type FieldChange } from '../changes/record.ts';
import { findProfile } from '../company/repo.ts';
import { deleteUnits, insertUnit, listUnitRows, parkLabels, updateUnit } from './repo.ts';

type ReplaceInput = z.output<typeof replaceUnitsRequestSchema>;

const labelsText = (labels: readonly string[]): string | null =>
  labels.length === 0 ? null : labels.join(', ');

export async function listUnits(ctx: Ctx): Promise<{ items: Unit[] }> {
  await ensureDefaults(ctx);
  return { items: (await listUnitRows(ctx)).map(({ id, label }) => ({ id, label })) };
}

export async function replaceUnits(ctx: Ctx, input: ReplaceInput): Promise<{ items: Unit[] }> {
  const before = await listUnitRows(ctx);
  const known = new Map(before.map((row) => [row.id, row]));
  const kept = new Set<string>();
  for (const item of input.items) {
    if (item.id !== undefined) {
      // An ID of another workspace looks exactly like an unknown one.
      if (!known.has(item.id) || kept.has(item.id)) throw notFound('Unit');
      kept.add(item.id);
    }
  }

  const removed = before.filter((row) => !kept.has(row.id));
  const renamed = input.items.filter(
    (item) => item.id !== undefined && known.get(item.id)?.label !== item.label,
  );

  const profile = await findProfile(ctx);
  const defaultUnitId = profile?.defaultUnitId ?? null;
  const removedDefaultId =
    defaultUnitId !== null && !kept.has(defaultUnitId) ? defaultUnitId : null;

  await deleteUnits(
    ctx,
    removed.map((row) => row.id),
  );
  await parkLabels(
    ctx,
    renamed.flatMap((item) => (item.id === undefined ? [] : [item.id])),
  );
  for (const [sort, item] of input.items.entries()) {
    if (item.id === undefined) await insertUnit(ctx, item.label, sort);
    else await updateUnit(ctx, item.id, { label: item.label, sort });
  }

  // The database sets the default unit of the company to empty when its unit is deleted.
  const after = await listUnitRows(ctx);
  const unitChanges: FieldChange[] = [
    {
      field: 'units',
      oldValue: labelsText(before.map((row) => row.label)),
      newValue: labelsText(after.map((row) => row.label)),
    },
  ];
  const companyChanges: FieldChange[] =
    removedDefaultId === null
      ? []
      : [
          {
            field: 'defaultUnitId',
            oldValue: before.find((row) => row.id === removedDefaultId)?.label ?? removedDefaultId,
            newValue: null,
          },
        ];
  const recorded = await recordChanges(ctx, 'units', unitChanges);
  await recordChanges(ctx, 'company', companyChanges);
  if (recorded.length > 0 || removedDefaultId !== null) {
    await ctx.emit(
      settingsEvents.UnitsChanged,
      {},
      {
        entity: { type: 'units', id: ctx.workspaceId },
        summary: 'Einheiten geändert',
        diff: auditDiff([...unitChanges, ...companyChanges]),
      },
    );
  }
  return { items: after.map(({ id, label }) => ({ id, label })) };
}
