// Old invoices taken over from another program (MIG-04). An old invoice is a
// finalized, unchangeable document like any other: it has its number as the old program printed
// it, the original PDF as its document, an open amount, and `legacy = true`. It has no items –
// the PDF is the document – and it never gets a number from BillJack's range. Payments, reminders
// and the tax adviser's lists treat it like a finalized invoice (R-RE-04, R-RE-07).
import { invoiceEvents, type DocumentRecipient } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { invoiceSearchText, invoiceStatus, retainUntil } from '@billjack/domain';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { files, type Ctx } from '../../kernel/index.ts';
import { getIssuerSnapshot } from '../settings/public.ts';
import * as repo from './repo.ts';

export interface LegacyInvoiceInput {
  /** The number the old program printed; kept as it is. */
  readonly number: string;
  readonly invoiceDate: string;
  readonly serviceDate: string | null;
  readonly dueDate: string | null;
  readonly grossCents: number;
  readonly openCents: number;
  readonly recipientName: string;
  /** The contact it belongs to, when the customer number matched one. */
  readonly contact: { readonly id: string; readonly number: string | null } | null;
  readonly customerNumber: string | null;
  readonly subject: string | null;
  readonly pdf: { readonly bytes: Uint8Array; readonly name: string };
}

export type LegacyInvoiceOutcome =
  | { readonly outcome: 'created'; readonly invoiceId: string }
  | { readonly outcome: 'duplicate'; readonly invoiceId: string };

const UNIQUE_VIOLATION = '23505';
const hasCode = (value: unknown, code: string): boolean =>
  typeof value === 'object' && value !== null && 'code' in value && value.code === code;
const isUniqueViolation = (error: unknown): boolean =>
  hasCode(error, UNIQUE_VIOLATION) ||
  (error instanceof Error && hasCode(error.cause, UNIQUE_VIOLATION));

/** The invoice with this number (an old one or one of BillJack's), if any. */
async function findByNumber(ctx: Ctx, number: string): Promise<string | null> {
  const [row] = await ctx.db
    .select({ id: schema.invoices.id })
    .from(schema.invoices)
    .where(
      and(
        eq(schema.invoices.workspaceId, ctx.workspaceId),
        eq(schema.invoices.kind, 'invoice'),
        eq(schema.invoices.number, number),
      ),
    )
    .limit(1);
  return row?.id ?? null;
}

/** Whether an invoice with this number exists – the dry run asks this and writes nothing. */
export async function legacyNumberExists(ctx: Ctx, number: string): Promise<boolean> {
  return (await findByNumber(ctx, number)) !== null;
}

/** Which of these numbers an invoice has already – the dry run of a whole file asks this. */
export async function existingInvoiceNumbers(
  ctx: Ctx,
  numbers: readonly string[],
): Promise<Set<string>> {
  const found = new Set<string>();
  for (let start = 0; start < numbers.length; start += 500) {
    const rows = await ctx.db
      .select({ number: schema.invoices.number })
      .from(schema.invoices)
      .where(
        and(
          eq(schema.invoices.workspaceId, ctx.workspaceId),
          eq(schema.invoices.kind, 'invoice'),
          inArray(schema.invoices.number, numbers.slice(start, start + 500)),
        ),
      );
    for (const row of rows) if (row.number !== null) found.add(row.number);
  }
  return found;
}

/**
 * Takes one old invoice over. A number that exists already is a duplicate: nothing is written
 * and the existing invoice is named, so a second run creates nothing. The company data must be
 * complete (the sender is stored with the document, R-RE-03): `COMPANY_INCOMPLETE` otherwise.
 */
export async function importLegacyInvoice(
  ctx: Ctx,
  input: LegacyInvoiceInput,
): Promise<LegacyInvoiceOutcome> {
  const existing = await findByNumber(ctx, input.number);
  if (existing !== null) return { outcome: 'duplicate', invoiceId: existing };

  const { taxStatus, ...issuer } = await getIssuerSnapshot(ctx, input.invoiceDate);
  const pdf = await files.store(ctx, {
    bytes: input.pdf.bytes,
    originalName: input.pdf.name,
    allowedMimeTypes: ['application/pdf'],
  });
  const recipient: DocumentRecipient = {
    name: input.recipientName,
    contactPerson: null,
    addressLines: [],
    country: null,
    vatId: null,
    number: input.contact?.number ?? input.customerNumber,
  };
  const today = ctx.clock.today();
  let id: string;
  try {
    id = await repo.insertInvoice(ctx, {
      kind: 'invoice',
      status: invoiceStatus({
        grossCents: input.grossCents,
        openCents: input.openCents,
        cancelled: false,
      }),
      number: input.number,
      contactId: input.contact?.id ?? null,
      recipient,
      issuer: { ...issuer, taxStatus },
      placeOfSupply: 'DE',
      invoiceDate: input.invoiceDate,
      serviceDate: input.serviceDate ?? input.invoiceDate,
      // Without a due date the invoice is due on its date: the old program's own term is not known.
      dueDate: input.dueDate ?? input.invoiceDate,
      subject: input.subject,
      headerTextResolved: '',
      footerTextResolved: '',
      taxMode: taxStatus.regime,
      // Only the gross amount is known: the tax split stays with the original PDF.
      netCents: input.grossCents,
      taxCents: 0,
      grossCents: input.grossCents,
      openCents: input.openCents,
      legacy: true,
      finalizedAt: ctx.clock.now(),
      pdfFileId: pdf.id,
      pdfSha256: pdf.sha256,
      retainUntil: retainUntil(today),
      searchText: invoiceSearchText({
        number: input.number,
        recipientName: input.recipientName,
        contactPerson: null,
        subject: input.subject,
      }),
    });
  } catch (error) {
    // Two requests with the same number at once: the unique index lets one in.
    if (isUniqueViolation(error)) {
      const winner = await findByNumber(ctx, input.number);
      if (winner !== null) return { outcome: 'duplicate', invoiceId: winner };
    }
    throw error;
  }
  await ctx.emit(
    invoiceEvents.InvoiceFinalized,
    {
      invoiceId: id,
      kind: 'invoice',
      number: input.number,
      contactId: input.contact?.id ?? null,
      invoiceDate: input.invoiceDate,
      dueDate: input.dueDate ?? input.invoiceDate,
      grossCents: input.grossCents,
      taxableDomestic: true,
      pdfFileId: pdf.id,
    },
    {
      entity: { type: 'invoice', id },
      summary: `Übernommene Rechnung ${input.number} festgeschrieben`,
    },
  );
  return { outcome: 'created', invoiceId: id };
}

export interface LegacySummary {
  readonly count: number;
  readonly grossCents: number;
  readonly openCents: number;
}

/** Count and sums of the old invoices – the reconciliation figures after a takeover. */
export async function legacySummary(ctx: Ctx): Promise<LegacySummary> {
  const [row] = await ctx.db
    .select({
      count: sql<number>`count(*)::int`,
      gross: sql<number>`coalesce(sum(${schema.invoices.grossCents}), 0)::bigint`,
      open: sql<number>`coalesce(sum(${schema.invoices.openCents}), 0)::bigint`,
    })
    .from(schema.invoices)
    .where(and(eq(schema.invoices.workspaceId, ctx.workspaceId), eq(schema.invoices.legacy, true)));
  return {
    count: Number(row?.count ?? 0),
    grossCents: Number(row?.gross ?? 0),
    openCents: Number(row?.open ?? 0),
  };
}

/**
 * Whether BillJack has handed out a number of this kind – old invoices keep the old program's
 * numbers and do not count. The start value of the range is fixed from then on (R-NUM-05).
 */
export async function hasIssuedNumbers(ctx: Ctx, kind: 'invoice' | 'correction'): Promise<boolean> {
  const [row] = await ctx.db
    .select({ id: schema.invoices.id })
    .from(schema.invoices)
    .where(
      and(
        eq(schema.invoices.workspaceId, ctx.workspaceId),
        eq(schema.invoices.kind, kind),
        eq(schema.invoices.legacy, false),
        sql`${schema.invoices.number} is not null`,
      ),
    )
    .limit(1);
  return row !== undefined;
}
