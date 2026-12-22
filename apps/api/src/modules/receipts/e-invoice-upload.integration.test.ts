// E-invoices uploaded by hand (RCP-13, R-KU-05): an XML file or the XML embedded in a PDF fills the
// new draft from its structured data – the same reading as the inbox's attachments. An XML file
// that is no e-invoice is refused; a plain PDF stays a plain draft; replacing the file changes no
// content. Real PostgreSQL through the testbed, invented data only.
import { schema } from '@billjack/db';
import { count, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TestWorkspace } from '../../kernel/testing/testbed.ts';
import {
  CII_XML,
  contentOf,
  createContact,
  errorOf,
  eventsOf,
  pdf,
  readReceipt,
  readUpload,
  startReceiptsBed,
  UBL_XML,
  uploadForm,
  zugferdPdf,
  type ReceiptsBed,
} from './testing.ts';

let t: ReceiptsBed;
const owner = () => t.sessions.owner;

beforeAll(async () => {
  t = await startReceiptsBed();
}, 120_000);

afterAll(async () => {
  await t?.bed.close();
});

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** The IBAN of the fixtures, normalised (the CII one is written with spaces). */
const FIXTURE_IBAN = 'DE89370400440532013000';

/** The CII fixture with another invoice number – a new file with a new hash. */
const ciiNumbered = (number: string): Uint8Array =>
  encoder.encode(decoder.decode(CII_XML()).replaceAll('DM-2027-0142', number));

const upload = (bytes: Uint8Array | string, name: string, session = owner(), type?: string) =>
  t.call('POST', '/upload', { session, form: uploadForm(bytes, name, {}, type) });

async function countRows(workspace: TestWorkspace = t.bed.workspaces.a) {
  return t.bed.inWorkspace(workspace, async (ctx) => {
    const [files] = await ctx.db.select({ n: count() }).from(schema.files);
    const [receipts] = await ctx.db.select({ n: count() }).from(schema.receipts);
    return { files: files?.n ?? 0, receipts: receipts?.n ?? 0 };
  });
}

async function contactWithIban(name: string, iban: string): Promise<string> {
  const contactId = await createContact(t, t.bed.workspaces.a, name);
  await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
    ctx.db.insert(schema.contactBankAccounts).values({
      workspaceId: ctx.workspaceId,
      contactId,
      iban,
    }),
  );
  return contactId;
}

describe('POST /receipts/upload – an e-invoice fills the draft (RCP-13)', () => {
  it('R-KU-05: a CII XML (declared text/xml) → a draft from its data, to the cent, the XML kept', async () => {
    const bytes = ciiNumbered('DM-2027-0201');
    const { receipt, duplicates, eInvoice } = await readUpload(
      await upload(bytes, 'xrechnung.xml', owner(), 'text/xml'),
    );
    expect(eInvoice).toEqual({ syntax: 'cii', embedded: false, findings: [] });
    expect(duplicates).toEqual([]);
    expect(receipt).toMatchObject({
      status: 'draft',
      source: 'e_invoice',
      direction: 'expense',
      number: 'DM-2027-0201',
      receiptDate: '2027-02-05',
      dueDate: '2027-02-19',
      serviceDate: '2027-02-03',
      counterpartyName: 'Druckerei Morgenrot GmbH',
      contactId: null,
      grossCents: 15091,
    });
    expect(receipt.items.map((line) => [line.amountCents, line.statedTax])).toEqual([
      [10591, { rateBp: 1900, cents: 1691 }],
      [4500, { rateBp: 700, cents: 294 }],
    ]);
    // Stored as `application/xml` – decided from the content, not from the declared type.
    expect(receipt.file).toMatchObject({ mime: 'application/xml', sizeBytes: bytes.length });
    expect((await eventsOf(t, receipt.id)).map((event) => event.payload)).toContainEqual(
      expect.objectContaining({ receiptId: receipt.id, source: 'e_invoice' }),
    );
  });

  it('R-KU-05: a ZUGFeRD PDF → filled from its embedded UBL, the PDF kept as the original', async () => {
    const { receipt, eInvoice } = await readUpload(await upload(zugferdPdf(UBL_XML()), 'h.pdf'));
    expect(eInvoice).toEqual({ syntax: 'ubl', embedded: true, findings: [] });
    expect(receipt).toMatchObject({
      source: 'e_invoice',
      number: 'KL-27-011',
      serviceDate: null,
      servicePeriodStart: '2027-01-01',
      servicePeriodEnd: '2027-01-31',
      grossCents: 28560,
    });
    expect(receipt.file?.mime).toBe('application/pdf');
  });

  it('takes the direction of the form for an e-invoice too', async () => {
    const response = await t.call('POST', '/upload', {
      session: owner(),
      form: uploadForm(ciiNumbered('DM-2027-0202'), 'e.xml', { direction: 'income' }),
    });
    expect((await readUpload(response)).receipt).toMatchObject({
      source: 'e_invoice',
      direction: 'income',
    });
  });

  it('a PDF without embedded XML stays a plain draft as before: source upload, eInvoice null', async () => {
    const { receipt, eInvoice } = await readUpload(await upload(pdf('ohne-xml'), 'a.pdf'));
    expect(eInvoice).toBeNull();
    expect(receipt).toMatchObject({ source: 'upload', number: null, items: [] });
  });

  it('an XML that is no e-invoice → 422 RECEIPT_E_INVOICE_UNREADABLE, no file record, no draft', async () => {
    const before = await countRows();
    const response = await upload('<?xml version="1.0"?><a><b>1</b></a>', 'daten.xml');
    expect(response.status).toBe(422);
    const error = await errorOf(response);
    expect(error.code).toBe('RECEIPT_E_INVOICE_UNREADABLE');
    expect(error.details).toBeUndefined();
    expect(await countRows()).toEqual(before);
  });

  it('an XML with a document type declaration is refused before reading (415), nothing stored', async () => {
    const before = await countRows();
    const response = await upload(
      '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "http://intern.billjack.example/">]><r>&x;</r>',
      'rechnung.xml',
    );
    expect(response.status).toBe(415);
    expect(await countRows()).toEqual(before);
  });

  it('R-KU-05: sets the contact only when exactly one contact has the IBAN; never stores the IBAN', async () => {
    const first = await contactWithIban('Druckerei Morgenrot GmbH', FIXTURE_IBAN);
    const one = await readUpload(await upload(ciiNumbered('DM-2027-0203'), 'k.xml'));
    expect(one.receipt.contactId).toBe(first);

    await contactWithIban('Morgenrot Doppelt GmbH', FIXTURE_IBAN);
    const two = await readUpload(await upload(ciiNumbered('DM-2027-0204'), 'k.xml'));
    expect(two.receipt.contactId).toBeNull();
    expect(two.receipt.counterpartyName).toBe('Druckerei Morgenrot GmbH');

    // Without a matching IBAN no contact, and no bank account is added to any contact.
    const accounts = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db.select().from(schema.contactBankAccounts),
    );
    expect(accounts).toHaveLength(2);
  });

  it('R-BEL-02: duplicates still work – the same e-invoice twice names the first draft', async () => {
    const bytes = ciiNumbered('DM-2027-0205');
    const first = await readUpload(await upload(bytes, 'erste.xml'));
    const second = await readUpload(await upload(bytes, 'zweite.xml'));
    expect(second.receipt.id).not.toBe(first.receipt.id);
    expect(second.duplicates.map((entry) => [entry.receiptId, entry.reason])).toEqual([
      [first.receipt.id, 'same_file'],
      [first.receipt.id, 'same_number'],
    ]);
  });
});

describe('PUT /receipts/:id/file with an XML file', () => {
  it('only swaps the file: the content of the draft stays as it is, eInvoice null', async () => {
    const { receipt } = await readUpload(await upload(pdf('vor-dem-tausch'), 'a.pdf'));
    const response = await t.call('PUT', `/${receipt.id}/file`, {
      session: owner(),
      form: uploadForm(ciiNumbered('DM-2027-0206'), 'neu.xml'),
    });
    const swapped = await readUpload(response, 200);
    expect(swapped.eInvoice).toBeNull();
    expect(swapped.receipt.file?.mime).toBe('application/xml');
    expect(swapped.receipt).toMatchObject({ source: 'upload', revision: receipt.revision });
    expect(contentOf(swapped.receipt)).toEqual(contentOf(receipt));
  });

  it('an XML that is no e-invoice is refused; the draft keeps its file', async () => {
    const { receipt } = await readUpload(await upload(pdf('bleibt-xml'), 'a.pdf'));
    const response = await t.call('PUT', `/${receipt.id}/file`, {
      session: owner(),
      form: uploadForm('<a>kein Beleg</a>', 'x.xml'),
    });
    expect(response.status).toBe(422);
    expect((await errorOf(response)).code).toBe('RECEIPT_E_INVOICE_UNREADABLE');
    const after = await readReceipt(await t.call('GET', `/${receipt.id}`, { session: owner() }));
    expect(after.file?.id).toBe(receipt.file?.id);
  });
});

describe('access', () => {
  it('read-only users cannot upload an e-invoice (403); nothing is stored', async () => {
    const before = await countRows();
    const response = await upload(ciiNumbered('DM-2027-0207'), 'r.xml', t.sessions.readonly);
    expect(response.status).toBe(403);
    expect(await countRows()).toEqual(before);
  });

  it('another workspace sees nothing of it, and its own upload does not find the IBAN contact', async () => {
    const { receipt } = await readUpload(await upload(ciiNumbered('DM-2027-0208'), 'a.xml'));
    const foreign = await t.call('GET', `/${receipt.id}`, { session: t.sessions.ownerB });
    expect(foreign.status).toBe(404);
    const list = (await (
      await t.call('GET', '?tab=all&limit=200', { session: t.sessions.ownerB })
    ).json()) as { items: { id: string }[] };
    expect(list.items.map((entry) => entry.id)).not.toContain(receipt.id);

    // Workspace B: same file, its own draft, no contact of A (contacts of A have the IBAN).
    const inB = await readUpload(
      await upload(ciiNumbered('DM-2027-0208'), 'b.xml', t.sessions.ownerB),
    );
    expect(inB.receipt).toMatchObject({ source: 'e_invoice', contactId: null });
    expect(inB.duplicates).toEqual([]);
    const rowB = await t.bed.inWorkspace(t.bed.workspaces.b, (ctx) =>
      ctx.db.select().from(schema.receipts).where(eq(schema.receipts.id, receipt.id)),
    );
    expect(rowB).toEqual([]);
  });
});
