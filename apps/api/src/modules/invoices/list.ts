// The invoice list (INV-01, INV-02): pages, the numbers at the tabs and the CSV export.
import {
  idSchema,
  INVOICE_SORTS,
  type InvoiceListItem,
  type InvoiceListQuery,
  type InvoiceStatus,
  type PlaceOfSupply,
  type invoiceExportQuerySchema,
  type invoiceSummaryQuerySchema,
} from '@billjack/contracts';
import { germanDate, isOverdue, searchWords } from '@billjack/domain';
import { z } from 'zod';
import { AppError, contentDisposition, csvCell, decimal, type Ctx } from '../../kernel/index.ts';
import * as repo from './repo.ts';

type SummaryQuery = z.output<typeof invoiceSummaryQuerySchema>;
type ExportQuery = z.output<typeof invoiceExportQuerySchema>;

// ── cursors ─────────────────────────────────────────────────────────────────────────────────

// An opaque cursor: sorting and tab it was made for, the sort value and ID of the last row.
const cursorSchema = z.object({
  s: z.enum(INVOICE_SORTS),
  t: z.string().max(20),
  v: z.string().max(100),
  i: idSchema,
});

const invalidCursor = (): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
    issues: [{ path: 'cursor', message: 'Invalid cursor' }],
  });

function encodeCursor(row: repo.ListRow, query: InvoiceListQuery): string {
  const raw = JSON.stringify({ s: query.sort, t: query.tab, v: row.sortValue, i: row.id });
  return Buffer.from(raw).toString('base64url');
}

function decodeCursor(raw: string, query: InvoiceListQuery): repo.PageCursor {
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
    kind: query.kind,
    words: searchWords(query.q ?? ''),
    contactId: query.contactId,
    from: query.from,
    to: query.to,
  };
}

function listItemOf(row: Omit<repo.ListRow, 'sortValue'>, today: string): InvoiceListItem {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    isOverdue:
      row.status !== 'cancelled' &&
      isOverdue({ openCents: row.openCents, dueDate: row.dueDate, today }),
    number: row.number,
    contactId: row.contactId,
    recipientName: row.recipientName,
    subject: row.subject,
    invoiceDate: row.invoiceDate,
    dueDate: row.dueDate,
    grossCents: row.grossCents,
    openCents: row.openCents,
    finalizedAt: row.finalizedAt?.toISOString() ?? null,
    firstSentAt: row.firstSentAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** `GET /invoices` */
export async function listInvoices(ctx: Ctx, query: InvoiceListQuery) {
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
  return {
    items: page.map((row) => listItemOf(row, today)),
    ...(rows.length > query.limit && last ? { nextCursor: encodeCursor(last, query) } : {}),
  };
}

/** `GET /invoices/summary` */
export async function invoiceSummary(ctx: Ctx, query: SummaryQuery) {
  return repo.summary(ctx, filterOf(query), ctx.clock.today());
}

/** For `public.ts`: finalized invoices with an open amount. */
export async function openInvoices(
  ctx: Ctx,
  filter: { kind?: 'invoice' | 'correction'; contactId?: string },
): Promise<InvoiceListItem[]> {
  const today = ctx.clock.today();
  const rows = await repo.openRows(ctx, {
    kind: filter.kind ?? 'invoice',
    contactId: filter.contactId,
  });
  return rows.map((row) => listItemOf(row, today));
}

// ── CSV export ──────────────────────────────────────────────────────────────────────────────

const STATUS_TEXT: Record<InvoiceStatus, string> = {
  draft: 'Entwurf',
  open: 'Offen',
  partially_paid: 'Teilbezahlt',
  paid: 'Bezahlt',
  cancelled: 'Storniert',
};

const PLACE_TEXT: Record<PlaceOfSupply, string> = {
  DE: 'Inland',
  EU_B2B: 'EU-Unternehmen',
  NON_EU_B2B: 'Drittland',
};

const HEADER = [
  'Nummer',
  'Rechnungsdatum',
  'Fällig am',
  'Kundennummer',
  'Empfänger',
  'Betreff',
  'Leistungsort',
  'Status',
  'Überfällig',
  'Brutto (EUR)',
  'Offen (EUR)',
];

/** `GET /invoices/export` – finalized invoices of the filter, `;`-separated, UTF-8 with BOM. */
export async function exportInvoices(ctx: Ctx, query: ExportQuery): Promise<Response> {
  const today = ctx.clock.today();
  const rows = await repo.exportRows(ctx, filterOf(query), query.tab, today);
  const lines = [
    HEADER,
    ...rows.map((row) => {
      const item = listItemOf(row, today);
      return [
        row.number ?? '',
        row.invoiceDate ? germanDate(row.invoiceDate) : '',
        row.dueDate ? germanDate(row.dueDate) : '',
        row.recipientNumber ?? '',
        row.recipientName ?? '',
        row.subject ?? '',
        PLACE_TEXT[row.placeOfSupply],
        STATUS_TEXT[row.status],
        item.isOverdue ? 'ja' : 'nein',
        decimal(row.grossCents),
        decimal(row.openCents),
      ];
    }),
  ];
  // The two amount columns are numbers this module formatted itself: they are not defused, so a
  // negative amount stays a number in the spreadsheet. Every other cell is text of the user.
  const amountColumns = new Set([HEADER.length - 2, HEADER.length - 1]);
  const line = (cells: string[], header: boolean): string =>
    cells
      .map((cell, index) => (!header && amountColumns.has(index) ? cell : csvCell(cell)))
      .join(';');
  const body = `\uFEFF${lines.map((cells, index) => line(cells, index === 0)).join('\r\n')}\r\n`;
  const name = query.kind === 'correction' ? 'rechnungskorrekturen.csv' : 'rechnungen.csv';
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': contentDisposition(name),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}
