// The receipt list (RCP-02, RCP-10): pages, the numbers at the tabs and the CSV export.
import {
  idSchema,
  RECEIPT_SORTS,
  type ReceiptListItem,
  type ReceiptListQuery,
  type ReceiptStatus,
  type receiptExportQuerySchema,
  type receiptSummaryQuerySchema,
} from '@billjack/contracts';
import { germanDate, isOverdue, searchWords } from '@billjack/domain';
import { z } from 'zod';
import { AppError, contentDisposition, csvCell, decimal, type Ctx } from '../../kernel/index.ts';
import * as repo from './repo.ts';
import { loadCategories } from './service.ts';

type SummaryQuery = z.output<typeof receiptSummaryQuerySchema>;
type ExportQuery = z.output<typeof receiptExportQuerySchema>;

// ── cursors ─────────────────────────────────────────────────────────────────────────────────

// An opaque cursor: sorting and tab it was made for, the sort value and ID of the last row.
const cursorSchema = z.object({
  s: z.enum(RECEIPT_SORTS),
  t: z.string().max(20),
  v: z.string().max(100),
  i: idSchema,
});

const invalidCursor = (): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
    issues: [{ path: 'cursor', message: 'Invalid cursor' }],
  });

function encodeCursor(row: repo.ListRow, query: ReceiptListQuery): string {
  const raw = JSON.stringify({ s: query.sort, t: query.tab, v: row.sortValue, i: row.id });
  return Buffer.from(raw).toString('base64url');
}

function decodeCursor(raw: string, query: ReceiptListQuery): repo.PageCursor {
  let parsed: z.infer<typeof cursorSchema>;
  try {
    parsed = cursorSchema.parse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')));
  } catch {
    throw invalidCursor();
  }
  if (parsed.s !== query.sort || parsed.t !== query.tab) throw invalidCursor();
  if (parsed.s.endsWith('gross') && !/^-?\d{1,15}$/.test(parsed.v)) throw invalidCursor();
  return { value: parsed.v, id: parsed.i };
}

// ── list and summary ────────────────────────────────────────────────────────────────────────

function filterOf(query: SummaryQuery): repo.ListFilter {
  return {
    direction: query.direction,
    words: searchWords(query.q ?? ''),
    contactId: query.contactId,
    categoryId: query.categoryId,
    from: query.from,
    to: query.to,
  };
}

/** A cancelled receipt owes nothing; the row keeps the total, the list shows 0. */
const openOf = (row: { status: ReceiptStatus; openCents: number }): number =>
  row.status === 'cancelled' ? 0 : row.openCents;

function listItemOf(
  row: Omit<repo.ListRow, 'sortValue'>,
  names: ReadonlyMap<string, string>,
  today: string,
): ReceiptListItem {
  const openCents = openOf(row);
  return {
    id: row.id,
    status: row.status,
    isOverdue: row.status !== 'cancelled' && isOverdue({ openCents, dueDate: row.dueDate, today }),
    direction: row.direction,
    number: row.number,
    contactId: row.contactId,
    counterpartyName: row.counterpartyName,
    receiptDate: row.receiptDate,
    dueDate: row.dueDate,
    grossCents: row.grossCents,
    openCents,
    categoryName:
      row.itemCount === 1 && row.firstCategoryId !== null
        ? (names.get(row.firstCategoryId) ?? null)
        : null,
    itemCount: row.itemCount,
    hasFile: row.fileId !== null,
    finalizedAt: row.finalizedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

async function categoryNames(ctx: Ctx, ids: Iterable<string | null>): Promise<Map<string, string>> {
  const categories = await loadCategories(ctx, ids);
  return new Map([...categories].map(([id, category]) => [id, category.name]));
}

/** `GET /receipts` */
export async function listReceipts(ctx: Ctx, query: ReceiptListQuery) {
  const today = ctx.clock.today();
  const cursor = query.cursor ? decodeCursor(query.cursor, query) : null;
  const rows = await repo.listRows(
    ctx,
    filterOf(query),
    query.tab,
    today,
    query.sort,
    cursor,
    query.limit + 1,
  );
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  const names = await categoryNames(
    ctx,
    page.map((row) => (row.itemCount === 1 ? row.firstCategoryId : null)),
  );
  return {
    items: page.map((row) => listItemOf(row, names, today)),
    ...(rows.length > query.limit && last ? { nextCursor: encodeCursor(last, query) } : {}),
  };
}

/** `GET /receipts/summary` */
export async function receiptSummary(ctx: Ctx, query: SummaryQuery) {
  return repo.summary(ctx, filterOf(query), ctx.clock.today());
}

/** For `public.ts`: finalized receipts with an open amount. */
export async function openReceipts(
  ctx: Ctx,
  filter: { direction?: 'expense' | 'income'; contactId?: string },
): Promise<ReceiptListItem[]> {
  const today = ctx.clock.today();
  const rows = await repo.openRows(ctx, filter);
  const names = await categoryNames(
    ctx,
    rows.map((row) => (row.itemCount === 1 ? row.firstCategoryId : null)),
  );
  return rows.map((row) => listItemOf(row, names, today));
}

// ── CSV export ──────────────────────────────────────────────────────────────────────────────

const STATUS_TEXT: Record<ReceiptStatus, string> = {
  draft: 'Entwurf',
  open: 'Offen',
  partially_paid: 'Teilbezahlt',
  paid: 'Bezahlt',
  cancelled: 'Storniert',
};

const DIRECTION_TEXT = { expense: 'Ausgabe', income: 'Einnahme' } as const;
const PAYMENT_TEXT = { bank: 'Bank', cash: 'Bar', private: 'Privat ausgelegt' } as const;

const HEADER = [
  'Nummer',
  'Belegdatum',
  'Fällig am',
  'Art',
  'Gegenseite',
  'Kategorien',
  'Zahlungsweg',
  'Status',
  'Überfällig',
  'Brutto (EUR)',
  'Offen (EUR)',
  'Privater Anteil (EUR)',
  'Steuer § 13b (EUR)',
  'Notiz',
];
/** Columns that hold amounts: numbers this module formatted itself, never defused. */
const AMOUNT_COLUMNS = new Set([9, 10, 11, 12]);

/** `GET /receipts/export` – finalized receipts of the filter, `;`-separated, UTF-8 with BOM. */
export async function exportReceipts(ctx: Ctx, query: ExportQuery): Promise<Response> {
  const today = ctx.clock.today();
  const rows = await repo.exportRows(ctx, filterOf(query), query.tab, today);
  const names = await categoryNames(
    ctx,
    rows.flatMap((row) => row.categoryIds),
  );
  const lines = [
    HEADER,
    ...rows.map((row) => {
      const item = listItemOf({ ...row, firstCategoryId: null }, names, today);
      return [
        row.number ?? '',
        row.receiptDate ? germanDate(row.receiptDate) : '',
        row.dueDate ? germanDate(row.dueDate) : '',
        DIRECTION_TEXT[row.direction],
        row.counterpartyName ?? '',
        [...new Set(row.categoryIds.map((id) => names.get(id) ?? ''))].filter(Boolean).join(' | '),
        PAYMENT_TEXT[row.paymentMethod],
        STATUS_TEXT[row.status],
        item.isOverdue ? 'ja' : 'nein',
        decimal(row.grossCents),
        decimal(item.openCents),
        decimal(row.privateTotalCents),
        row.rcTaxCents === null ? '' : decimal(row.rcTaxCents),
        row.notes ?? '',
      ];
    }),
  ];
  const line = (cells: string[], header: boolean): string =>
    cells
      .map((cell, index) => (!header && AMOUNT_COLUMNS.has(index) ? cell : csvCell(cell)))
      .join(';');
  const body = `\uFEFF${lines.map((cells, index) => line(cells, index === 0)).join('\r\n')}\r\n`;
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': contentDisposition('belege.csv'),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}
