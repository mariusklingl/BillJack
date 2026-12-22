// R-KOR-01, R-KOR-03 for taken-over invoices against a real PostgreSQL: an old invoice knows only
// its gross amount. Its cancellation reverses it as one collective item "Storno Rechnung <Nr.>
// vom <Datum>" – never as a discount – and addresses the contact as it is at the time of the
// cancellation; without an address the check blocks. A correction in part is refused: only the
// whole can be cancelled. Invented data only.
import { correctionIncompleteDetailsSchema, type DocumentSnapshot } from '@billjack/contracts';
import { renderInvoicePdf } from '@billjack/pdf';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppError } from '../../kernel/index.ts';
import { cancelInvoice, correctionSource, createCorrectionDraft } from './corrections.ts';
import type { InvoicesDeps } from './deps.ts';
import { importLegacyInvoice, type LegacyInvoiceInput } from './legacy.ts';
import * as repo from './repo.ts';
import {
  addTaxStatus,
  createContact,
  organization,
  setCompany,
  startInvoicesBed,
  type InvoicesBed,
} from './testing.ts';

let t: InvoicesBed;
const documents: DocumentSnapshot[] = [];
const deps: InvoicesDeps = {
  renderPdf: (document, layout, assets) => {
    documents.push(document);
    return renderInvoicePdf(document, layout, assets);
  },
};

const PDF = new Uint8Array(
  Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n'),
);

beforeAll(async () => {
  t = await startInvoicesBed();
  await setCompany(t, t.bed.workspaces.a);
  await addTaxStatus(t, t.bed.workspaces.a, { validFrom: '2026-01-01' });
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

const inA = <T>(fn: Parameters<typeof t.bed.inWorkspace<T>>[1]) =>
  t.bed.inWorkspace(t.bed.workspaces.a, fn);

async function legacy(number: string, contact: LegacyInvoiceInput['contact']): Promise<string> {
  const outcome = await inA((ctx) =>
    importLegacyInvoice(ctx, {
      number,
      invoiceDate: '2026-11-02',
      serviceDate: null,
      dueDate: null,
      grossCents: 1_000_00,
      openCents: 1_000_00,
      recipientName: 'Strandkorb AG',
      contact,
      customerNumber: null,
      subject: 'Website-Relaunch',
      pdf: { bytes: PDF, name: `${number}.pdf` },
    }),
  );
  return outcome.invoiceId;
}

const refusalOf = async (promise: Promise<unknown>): Promise<AppError> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error('not refused');
};

describe('R-KOR-01: cancelling a taken-over invoice', () => {
  it('R-KOR-03: one collective item over the gross amount, the address of the contact, no discount', async () => {
    const contact = await createContact(
      t,
      t.bed.workspaces.a,
      organization({ organizationName: 'Strandkorb AG', number: '1040' }),
    );
    const invoiceId = await legacy('ALT-2026-017', contact);
    documents.length = 0;
    const correction = await inA((ctx) =>
      cancelInvoice(ctx, deps, { invoiceId, reason: 'Doppelt erfasst' }),
    );

    expect(correction.grossCents).toBe(-1_000_00);
    const [document] = documents;
    expect(document?.items.map((line) => [line.name, line.quantityMilli, line.netCents])).toEqual([
      ['Storno Rechnung ALT-2026-017 vom 02.11.2026', -1000, -1_000_00],
    ]);
    expect(document?.subtotalCents).toBe(-1_000_00);
    expect(document?.totalDiscountCents).toBe(0);
    expect(document?.grossCents).toBe(-1_000_00);
    expect(document?.recipient).toMatchObject({
      name: 'Strandkorb AG',
      addressLines: ['Werftstraße 8', '24143 Kiel'],
      number: '1040',
    });
    // The stored correction says the same.
    const items = await inA((ctx) => repo.loadItems(ctx, correction.id));
    expect(items.map((line) => [line.name, line.netCents])).toEqual([
      ['Storno Rechnung ALT-2026-017 vom 02.11.2026', -1_000_00],
    ]);
    expect(correction.recipient?.addressLines).toEqual(['Werftstraße 8', '24143 Kiel']);
    const invoice = await inA((ctx) => repo.findRow(ctx, invoiceId));
    expect(invoice?.status).toBe('cancelled');
  });

  it('R-KOR-01: without an address the cancellation is blocked with recipient_address_missing', async () => {
    const invoiceId = await legacy('ALT-2026-018', null);
    const refusal = await refusalOf(
      inA((ctx) => cancelInvoice(ctx, deps, { invoiceId, reason: 'Doppelt erfasst' })),
    );
    expect(refusal.code).toBe('CORRECTION_INCOMPLETE');
    expect(correctionIncompleteDetailsSchema.parse(refusal.details).findings).toEqual([
      { code: 'recipient_address_missing', severity: 'blocker', path: null },
    ]);
    expect((await inA((ctx) => repo.correctionsOf(ctx, invoiceId))).length).toBe(0);
  });

  it('R-KOR-01: taken over without a contact, it is cancelled towards the contact the request names', async () => {
    const invoiceId = await legacy('ALT-2026-020', null);
    const contact = await createContact(
      t,
      t.bed.workspaces.a,
      organization({ organizationName: 'Strandkorb AG', number: '1041' }),
    );
    documents.length = 0;
    const correction = await inA((ctx) =>
      cancelInvoice(ctx, deps, {
        invoiceId,
        reason: 'Doppelt erfasst',
        contactId: contact.id,
      }),
    );
    expect(correction.contactId).toBe(contact.id);
    expect(documents[0]?.recipient).toMatchObject({
      name: 'Strandkorb AG',
      addressLines: ['Werftstraße 8', '24143 Kiel'],
    });
    // The invoice itself stays as it was taken over: cancelled, still without a contact.
    const invoice = await inA((ctx) => repo.findRow(ctx, invoiceId));
    expect([invoice?.status, invoice?.contactId]).toEqual(['cancelled', null]);
    // Reading the correction again addresses the same contact.
    const again = await inA((ctx) => correctionSource(ctx, invoiceId));
    expect(again.cancelBlocker).toBe('invoice_cancelled');
  });

  it('R-KOR-01: an invoice with a contact keeps it – a contact in the request changes nothing', async () => {
    const own = await createContact(
      t,
      t.bed.workspaces.a,
      organization({ organizationName: 'Strandkorb AG', number: '1042' }),
    );
    const other = await createContact(
      t,
      t.bed.workspaces.a,
      organization({ organizationName: 'Dünenblick KG', number: '1043' }),
    );
    const invoiceId = await legacy('ALT-2026-021', own);
    const correction = await inA((ctx) =>
      cancelInvoice(ctx, deps, {
        invoiceId,
        reason: 'Doppelt erfasst',
        contactId: other.id,
      }),
    );
    expect(correction.contactId).toBe(own.id);
    expect(correction.recipient?.name).toBe('Strandkorb AG');
  });

  it('R-KOR-04: a taken-over invoice is not corrected in part – only cancelled as a whole', async () => {
    const contact = await createContact(t, t.bed.workspaces.a, organization());
    const invoiceId = await legacy('ALT-2026-019', contact);
    const source = await inA((ctx) => correctionSource(ctx, invoiceId));
    expect(source.items).toEqual([
      expect.objectContaining({
        name: 'Storno Rechnung ALT-2026-019 vom 02.11.2026',
        netCents: 1_000_00,
        correctable: false,
      }),
    ]);
    expect(source.totalDiscountCents).toBe(0);
    expect(source.cancelBlocker).toBeNull();
    const refusal = await refusalOf(inA((ctx) => createCorrectionDraft(ctx, invoiceId)));
    expect([refusal.status, refusal.code]).toEqual([409, 'CORRECTION_LEGACY_CANCEL_ONLY']);
  });
});
