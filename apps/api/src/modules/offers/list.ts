// The offer list: pages newest first, the numbers at the tabs, and the offers that expire soon.
import {
  documentRecipientSchema,
  idSchema,
  OFFER_LIST_TABS,
  type OfferListItem,
  type OfferListQuery,
  type OfferSummary,
} from '@billjack/contracts';
import { searchWords } from '@billjack/domain';
import { z } from 'zod';
import { AppError, type Ctx } from '../../kernel/index.ts';
import * as repo from './repo.ts';
import { isExpired } from './service.ts';

const cursorSchema = z.object({ t: z.string().max(20), c: z.iso.datetime(), i: idSchema });

const invalidCursor = (): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
    issues: [{ path: 'cursor', message: 'Invalid cursor' }],
  });

function decodeCursor(raw: string, tab: string): repo.PageCursor {
  let parsed: z.infer<typeof cursorSchema>;
  try {
    parsed = cursorSchema.parse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')));
  } catch {
    throw invalidCursor();
  }
  if (parsed.t !== tab) throw invalidCursor();
  return { createdAt: new Date(parsed.c), id: parsed.i };
}

const encodeCursor = (row: repo.ListRow, tab: string): string =>
  Buffer.from(JSON.stringify({ t: tab, c: row.createdAt.toISOString(), i: row.id })).toString(
    'base64url',
  );

export function listItemOf(row: repo.ListRow, today: string): OfferListItem {
  const recipient = documentRecipientSchema.nullable().safeParse(row.recipient ?? null);
  return {
    id: row.id,
    status: row.status,
    isExpired: isExpired(row, today),
    number: row.number,
    version: row.version,
    contactId: row.contactId,
    recipientName: recipient.success ? (recipient.data?.name ?? null) || null : null,
    subject: row.subject,
    offerDate: row.offerDate,
    validUntil: row.validUntil,
    grossCents: row.grossCents,
    sentAt: row.sentAt?.toISOString() ?? null,
    invoiceId: row.invoiceId,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** `GET /offers` */
export async function listOffers(ctx: Ctx, query: OfferListQuery) {
  const today = ctx.clock.today();
  const cursor = query.cursor ? decodeCursor(query.cursor, query.tab) : null;
  const filter = { words: searchWords(query.q ?? ''), contactId: query.contactId };
  const rows = await repo.listRows(ctx, filter, query.tab, today, cursor, query.limit + 1);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map((row) => listItemOf(row, today)),
    ...(rows.length > query.limit && last ? { nextCursor: encodeCursor(last, query.tab) } : {}),
  };
}

/** `GET /offers/summary` */
export async function offerSummary(
  ctx: Ctx,
  query: { q?: string | undefined; contactId?: string | undefined },
): Promise<OfferSummary> {
  const today = ctx.clock.today();
  const filter = { words: searchWords(query.q ?? ''), contactId: query.contactId };
  const counts = { all: 0, draft: 0, open: 0, expired: 0, accepted: 0, rejected: 0, superseded: 0 };
  // One after the other: all queries of a request share the connection of its transaction.
  for (const tab of OFFER_LIST_TABS) counts[tab] = await repo.countByTab(ctx, filter, tab, today);
  return { counts };
}
