// The e-invoice of a finalized invoice (INV-20): XRechnung 3.0 (UN/CEFACT CII)
// written once on request from what was frozen with the invoice, stored as a file with its hash
// and from then on only read – never calculated again. The buyer's e-mail (BT-49) is the one
// thing the frozen invoice does not hold; it is taken from the contact when the XML is written.
// Checked by tests, not by the official validator (KoSIT) – the contract says so
// (`officiallyValidated: false`).
import {
  XRECHNUNG_VERSION,
  eInvoiceEvents,
  type EInvoice,
  type EInvoiceMissingField,
  type EInvoiceState,
  type EInvoiceUnsupportedReason,
  type Invoice,
} from '@billjack/contracts';
import { documentSnapshotOfInvoice } from '@billjack/domain';
import { buildXRechnung, type XRechnungResult } from '@billjack/domain/e-invoice';
import { AppError, fileResponse, files, notFound, type Ctx } from '../../kernel/index.ts';
import { getBillingRecipient } from '../contacts/public.ts';
import * as repo from './repo.ts';
import { requireInvoice, requireRow } from './service.ts';

const incomplete = (missing: EInvoiceMissingField[]): AppError =>
  new AppError(422, 'E_INVOICE_INCOMPLETE', 'Data required for the e-invoice is missing', {
    missing,
  });
const unsupported = (reason: EInvoiceUnsupportedReason): AppError =>
  new AppError(409, 'E_INVOICE_UNSUPPORTED', 'No e-invoice can be written for this document', {
    reason,
  });

async function eInvoiceOf(ctx: Ctx, row: repo.EInvoiceRow): Promise<EInvoice> {
  const file = await repo.fileRefOf(ctx, row.fileId);
  if (!file) throw new Error('The file of an e-invoice is missing');
  return {
    id: row.id,
    invoiceId: row.invoiceId,
    format: 'xrechnung_cii',
    formatVersion: row.formatVersion,
    file,
    officiallyValidated: false,
    createdAt: row.createdAt.toISOString(),
  };
}

/** The XML as it would be written now – or why not. Writes nothing. */
async function prepare(
  ctx: Ctx,
  invoice: Invoice,
): Promise<XRechnungResult | { ok: false; unsupported: 'not_finalized' }> {
  if (invoice.kind !== 'invoice') return { ok: false, unsupported: 'not_an_invoice' };
  const document = documentSnapshotOfInvoice(invoice);
  if (document === null) return { ok: false, unsupported: 'not_finalized' };
  const buyerEmail = invoice.contactId
    ? (await getBillingRecipient(ctx, invoice.contactId)).email
    : null;
  return buildXRechnung(document, { buyerEmail, buyerReference: null });
}

/** `GET /invoices/:id/e-invoice` */
export async function eInvoiceState(ctx: Ctx, id: string): Promise<EInvoiceState> {
  const invoice = await requireInvoice(ctx, id);
  const stored = await repo.findEInvoice(ctx, id);
  if (stored) return { eInvoice: await eInvoiceOf(ctx, stored), missing: [], unsupported: null };
  const result = await prepare(ctx, invoice);
  if (result.ok) return { eInvoice: null, missing: [], unsupported: null };
  return 'missing' in result
    ? { eInvoice: null, missing: result.missing, unsupported: null }
    : { eInvoice: null, missing: [], unsupported: result.unsupported };
}

/**
 * `POST /invoices/:id/e-invoice` – writes the XML once. The invoice row is held `FOR UPDATE`, so
 * two requests at once write one file; a repeated request answers with the stored one.
 */
export async function createEInvoice(
  ctx: Ctx,
  id: string,
): Promise<{ eInvoice: EInvoice; created: boolean }> {
  await requireRow(ctx, id, { lock: true });
  const existing = await repo.findEInvoice(ctx, id);
  if (existing) return { eInvoice: await eInvoiceOf(ctx, existing), created: false };
  const invoice = await requireInvoice(ctx, id);
  const result = await prepare(ctx, invoice);
  if (!result.ok) {
    throw 'missing' in result ? incomplete(result.missing) : unsupported(result.unsupported);
  }
  const file = await files.store(ctx, {
    bytes: new TextEncoder().encode(result.xml),
    originalName: `XRechnung_${invoice.number ?? id}.xml`,
    allowedMimeTypes: ['application/xml'],
  });
  const row = await repo.insertEInvoice(ctx, {
    invoiceId: id,
    formatVersion: XRECHNUNG_VERSION,
    fileId: file.id,
    sha256: file.sha256,
  });
  await ctx.emit(
    eInvoiceEvents.EInvoiceCreated,
    { eInvoiceId: row.id, invoiceId: id, format: 'xrechnung_cii', fileId: file.id },
    { entity: { type: 'invoice', id }, summary: 'XRechnung erzeugt' },
  );
  return { eInvoice: await eInvoiceOf(ctx, row), created: true };
}

/** `GET /invoices/:id/e-invoice/xml` – always the stored file, as a download. */
export async function eInvoiceXmlResponse(ctx: Ctx, id: string): Promise<Response> {
  await requireInvoice(ctx, id);
  const stored = await repo.findEInvoice(ctx, id);
  if (!stored) throw notFound('E-invoice');
  return fileResponse(await files.read(ctx, stored.fileId), 'attachment');
}
