// Letterhead (SET-06): logo position, accent colour, font, footer columns, sender line, fold
// marks, and the default of the GiroCode switch of new invoice drafts (R-PAY-01). Without a saved
// row the defaults of the contract apply. Finalized documents keep the look they were created
// with, so changing this never touches an existing document.
import {
  DEFAULT_LAYOUT_SETTINGS,
  settingsEvents,
  type LayoutSettings,
  type updateLayoutSettingsRequestSchema,
} from '@billjack/contracts';
import type { z } from 'zod';
import type { Ctx } from '../../../kernel/index.ts';
import { auditDiff, recordChanges, type FieldChange } from '../changes/record.ts';
import { findLayout, saveLayout, type LayoutRow, type LayoutValues } from './repo.ts';

type LayoutInput = z.output<typeof updateLayoutSettingsRequestSchema>;

const POSITION_TEXT = { left: 'Links', center: 'Mitte', right: 'Rechts' } as const;
const FONT_TEXT = { source_sans_3: 'Source Sans 3' } as const;
const yesNo = (value: boolean): string => (value ? 'Ja' : 'Nein');

function toSettings(row: LayoutRow | null): LayoutSettings {
  const values: LayoutValues = row ?? DEFAULT_LAYOUT_SETTINGS;
  return {
    logoPosition: values.logoPosition,
    accentColor: values.accentColor,
    font: values.font,
    footerCompany: values.footerCompany,
    footerContact: values.footerContact,
    footerBank: values.footerBank,
    returnAddressLine: values.returnAddressLine,
    foldMarks: values.foldMarks,
    paymentCode: values.paymentCode,
    updatedAt: row ? row.updatedAt.toISOString() : null,
  };
}

function layoutChanges(before: LayoutValues, after: LayoutValues): FieldChange[] {
  return [
    {
      field: 'logoPosition',
      oldValue: POSITION_TEXT[before.logoPosition],
      newValue: POSITION_TEXT[after.logoPosition],
    },
    { field: 'accentColor', oldValue: before.accentColor, newValue: after.accentColor },
    { field: 'font', oldValue: FONT_TEXT[before.font], newValue: FONT_TEXT[after.font] },
    {
      field: 'footerCompany',
      oldValue: yesNo(before.footerCompany),
      newValue: yesNo(after.footerCompany),
    },
    {
      field: 'footerContact',
      oldValue: yesNo(before.footerContact),
      newValue: yesNo(after.footerContact),
    },
    {
      field: 'footerBank',
      oldValue: yesNo(before.footerBank),
      newValue: yesNo(after.footerBank),
    },
    {
      field: 'returnAddressLine',
      oldValue: yesNo(before.returnAddressLine),
      newValue: yesNo(after.returnAddressLine),
    },
    { field: 'foldMarks', oldValue: yesNo(before.foldMarks), newValue: yesNo(after.foldMarks) },
    {
      field: 'paymentCode',
      oldValue: yesNo(before.paymentCode),
      newValue: yesNo(after.paymentCode),
    },
  ];
}

export async function getLayoutSettings(ctx: Ctx): Promise<LayoutSettings> {
  return toSettings(await findLayout(ctx));
}

export async function updateLayoutSettings(ctx: Ctx, input: LayoutInput): Promise<LayoutSettings> {
  const row = await findLayout(ctx);
  const before: LayoutValues = row ?? DEFAULT_LAYOUT_SETTINGS;
  // Without `paymentCode` the stored switch stays (a client of the letterhead that predates it).
  const values: LayoutValues = { ...input, paymentCode: input.paymentCode ?? before.paymentCode };
  const changes = layoutChanges(before, values);
  const fields = await recordChanges(ctx, 'layout', changes);
  if (fields.length === 0 && row) return toSettings(row);
  await saveLayout(ctx, values);
  if (fields.length > 0) {
    await ctx.emit(
      settingsEvents.LayoutSettingsUpdated,
      { fields },
      {
        entity: { type: 'layout_settings', id: ctx.workspaceId },
        summary: 'Briefpapier geändert',
        diff: auditDiff(changes),
      },
    );
  }
  return toSettings(await findLayout(ctx));
}
