// Opaque page cursors: the sort value and ID of the last row of a page (keyset pagination).
import type { ContactListQuery } from '@billjack/contracts';
import { idSchema } from '@billjack/contracts';
import { z } from 'zod';
import { AppError } from '../../kernel/index.ts';
import type { PageCursor } from './repo.ts';

const cursorSchema = z.object({ s: z.string(), v: z.string().max(400), i: idSchema });

export function encodeCursor(cursor: PageCursor, sort: ContactListQuery['sort']): string {
  return Buffer.from(JSON.stringify({ s: sort, v: cursor.value, i: cursor.id })).toString(
    'base64url',
  );
}

const invalid = (): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
    issues: [{ path: 'cursor', message: 'Invalid cursor' }],
  });

/** A cursor belongs to the sorting it was made for; anything else is refused. */
export function decodeCursor(raw: string, sort: ContactListQuery['sort']): PageCursor {
  try {
    const parsed = cursorSchema.parse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')));
    if (parsed.s !== sort) throw invalid();
    return { value: parsed.v, id: parsed.i };
  } catch {
    throw invalid();
  }
}
