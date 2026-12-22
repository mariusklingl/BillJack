// Starting values of a workspace: the units and one default text per kind (SET-05, SET-07).
// `ensureDefaults` is idempotent and safe under parallel calls (conflicts do nothing), so the
// event handler on `workspace.created` and the read routes may both call it.
import { DEFAULT_UNITS, TEXT_TEMPLATE_KINDS } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, eq, sql } from 'drizzle-orm';
import type { Ctx } from '../../../kernel/index.ts';
import { insertDefaultUnits } from '../units/repo.ts';
import { insertDefaultTemplate, kindsWithTemplates } from '../text-templates/repo.ts';
import { DEFAULT_TEMPLATES } from './texts.ts';

async function unitsNeedDefaults(ctx: Ctx): Promise<boolean> {
  const units = schema.units;
  const [unit] = await ctx.db
    .select({ id: units.id })
    .from(units)
    .where(eq(units.workspaceId, ctx.workspaceId))
    .limit(1);
  if (unit) return false;
  // A list that was emptied on purpose stays empty: the change log remembers it.
  const changes = schema.settingsChanges;
  const [logged] = await ctx.db
    .select({ id: changes.id })
    .from(changes)
    .where(and(eq(changes.workspaceId, ctx.workspaceId), sql`${changes.area} = 'units'`))
    .limit(1);
  return logged === undefined;
}

/**
 * Creates the units (when the workspace never had any) and the default text of every kind
 * that has no template yet. Changes nothing else.
 */
export async function ensureDefaults(ctx: Ctx): Promise<void> {
  if (await unitsNeedDefaults(ctx)) await insertDefaultUnits(ctx, DEFAULT_UNITS);
  const present = await kindsWithTemplates(ctx);
  for (const kind of TEXT_TEMPLATE_KINDS) {
    if (present.has(kind)) continue;
    const template = DEFAULT_TEMPLATES.find((item) => item.kind === kind);
    if (template) await insertDefaultTemplate(ctx, template);
  }
}
