// Text templates (SET-05, R-KU-02): headers, footers, mail texts and the small-business notice.
// Every change writes the change log and emits one event, in the caller's transaction.
import {
  settingsEvents,
  type TextTemplate,
  type TextTemplateKind,
  type createTextTemplateRequestSchema,
  type updateTextTemplateRequestSchema,
} from '@billjack/contracts';
import type { z } from 'zod';
import { AppError, notFound, type Ctx } from '../../../kernel/index.ts';
import { auditDiff, recordChanges, type FieldChange } from '../changes/record.ts';
import { ensureDefaults } from '../defaults/service.ts';
import {
  deleteTemplate,
  findDefaultTemplate,
  findTemplate,
  insertTemplate,
  listTemplateRows,
  lockKind,
  moveDefault,
  updateTemplate,
  type TemplateRow,
} from './repo.ts';

type CreateInput = z.output<typeof createTextTemplateRequestSchema>;
type UpdateInput = z.output<typeof updateTextTemplateRequestSchema>;

function toTemplate(row: TemplateRow): TextTemplate {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    subject: row.subject,
    body: row.body,
    isDefault: row.isDefault,
    updatedAt: row.updatedAt.toISOString(),
  };
}

const required = (message: string): AppError =>
  new AppError(409, 'TEXT_TEMPLATE_REQUIRED', message);

/** Key of a template in the change log, e.g. `mail_invoice:Standard`. */
const keyOf = (kind: TextTemplateKind, name: string): string => `${kind}:${name}`;

async function announce(
  ctx: Ctx,
  row: Pick<TemplateRow, 'id' | 'kind' | 'name'>,
  change: 'created' | 'updated' | 'deleted' | 'made_default',
  changes: readonly FieldChange[],
  summary: string,
): Promise<void> {
  await ctx.emit(
    settingsEvents.TextTemplateChanged,
    { templateId: row.id, kind: row.kind, change },
    { entity: { type: 'text_template', id: row.id }, summary, diff: auditDiff(changes) },
  );
}

export async function listTextTemplates(
  ctx: Ctx,
  kind?: TextTemplateKind,
): Promise<{ items: TextTemplate[] }> {
  await ensureDefaults(ctx);
  return { items: (await listTemplateRows(ctx, kind)).map(toTemplate) };
}

/** For `public.ts`: the default text of a kind. */
export async function getDefaultTemplate(
  ctx: Ctx,
  kind: TextTemplateKind,
): Promise<TextTemplate | null> {
  await ensureDefaults(ctx);
  const row = await findDefaultTemplate(ctx, kind);
  return row ? toTemplate(row) : null;
}

export async function createTextTemplate(ctx: Ctx, input: CreateInput): Promise<TextTemplate> {
  await ensureDefaults(ctx);
  // A new template is no default; the first one of a kind has been created by `ensureDefaults`.
  const row = await insertTemplate(ctx, input, false);
  const key = keyOf(row.kind, row.name);
  const changes: FieldChange[] = [{ field: key, oldValue: null, newValue: row.body }];
  await recordChanges(ctx, 'text_template', changes);
  await announce(ctx, row, 'created', changes, `Textvorlage ${row.name} angelegt`);
  return toTemplate(row);
}

export async function changeTextTemplate(
  ctx: Ctx,
  id: string,
  input: UpdateInput,
): Promise<TextTemplate> {
  const current = await findTemplate(ctx, id);
  if (!current) throw notFound('Text template');
  if (current.kind !== input.kind) {
    throw new AppError(400, 'VALIDATION_FAILED', 'The kind of a template cannot change', {
      issues: [{ path: 'kind', message: 'Cannot be changed' }],
    });
  }
  const key = keyOf(current.kind, current.name);
  const changes: FieldChange[] = [
    { field: `${key}.name`, oldValue: current.name, newValue: input.name },
    { field: `${key}.subject`, oldValue: current.subject, newValue: input.subject },
    { field: `${key}.body`, oldValue: current.body, newValue: input.body },
  ];
  const fields = await recordChanges(ctx, 'text_template', changes);
  if (fields.length === 0) return toTemplate(current);
  await updateTemplate(ctx, id, input);
  const updated = await findTemplate(ctx, id);
  if (!updated) throw notFound('Text template');
  await announce(ctx, updated, 'updated', changes, `Textvorlage ${updated.name} geändert`);
  return toTemplate(updated);
}

export async function removeTextTemplate(ctx: Ctx, id: string): Promise<void> {
  const current = await findTemplate(ctx, id);
  if (!current) throw notFound('Text template');
  // Lock the kind first: a parallel "make default" must not slip a default under the deletion.
  const siblings = await lockKind(ctx, current.kind);
  const locked = siblings.find((row) => row.id === id);
  if (!locked) throw notFound('Text template');
  if (locked.isDefault) {
    throw required(
      'The default of a kind cannot be deleted; make another template the default first',
    );
  }
  if (current.kind === 'small_business_notice' && siblings.length <= 1) {
    throw required('The small-business notice (R-KU-02) cannot be deleted');
  }
  await deleteTemplate(ctx, id);
  const changes: FieldChange[] = [
    { field: keyOf(current.kind, current.name), oldValue: current.body, newValue: null },
  ];
  await recordChanges(ctx, 'text_template', changes);
  await announce(ctx, current, 'deleted', changes, `Textvorlage ${current.name} gelöscht`);
}

export async function makeDefaultTextTemplate(ctx: Ctx, id: string): Promise<TextTemplate> {
  const current = await findTemplate(ctx, id);
  if (!current) throw notFound('Text template');
  const siblings = await lockKind(ctx, current.kind);
  const locked = siblings.find((row) => row.id === id);
  if (!locked) throw notFound('Text template');
  if (locked.isDefault) return toTemplate(locked);

  const previous = siblings.find((row) => row.isDefault);
  await moveDefault(ctx, current.kind, id);
  const changes: FieldChange[] = [];
  if (previous) {
    changes.push({
      field: `${keyOf(previous.kind, previous.name)}.isDefault`,
      oldValue: 'Ja',
      newValue: 'Nein',
    });
  }
  changes.push({
    field: `${keyOf(current.kind, current.name)}.isDefault`,
    oldValue: 'Nein',
    newValue: 'Ja',
  });
  await recordChanges(ctx, 'text_template', changes);
  const updated = await findTemplate(ctx, id);
  if (!updated) throw notFound('Text template');
  await announce(
    ctx,
    updated,
    'made_default',
    changes,
    `Textvorlage ${updated.name} zum Standard gemacht`,
  );
  return toTemplate(updated);
}
