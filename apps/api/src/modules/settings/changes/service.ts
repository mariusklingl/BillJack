import { idSchema, type SettingsArea, type SettingsChange } from '@billjack/contracts';
import { AppError, type Ctx } from '../../../kernel/index.ts';
import { listChanges } from './repo.ts';

function decodeCursor(cursor: string | undefined): string | undefined {
  if (cursor === undefined) return undefined;
  const parsed = idSchema.safeParse(cursor);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
      issues: [{ path: 'cursor', message: 'Invalid cursor' }],
    });
  }
  return parsed.data;
}

/** Newest first. The cursor is the ID of the last entry of the previous page. */
export async function listSettingsChanges(
  ctx: Ctx,
  query: { area?: SettingsArea | undefined; cursor?: string | undefined; limit: number },
): Promise<{ items: SettingsChange[]; nextCursor?: string }> {
  const rows = await listChanges(ctx, {
    area: query.area,
    after: decodeCursor(query.cursor),
    limit: query.limit + 1,
  });
  const page = rows.slice(0, query.limit);
  const items = page.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
  const last = page.at(-1);
  return rows.length > query.limit && last ? { items, nextCursor: last.id } : { items };
}
