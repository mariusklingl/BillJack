// The e-invoice of a finalized invoice (INV-20) through the routes: what is
// missing is named before anything is written; writing happens once (two requests at once → one
// file), the stored XML is read back with the same sums as the invoice, and nothing is calculated
// again. Not checked by the official validator – the answer says so.
import {
  eInvoiceEvents,
  eInvoiceSchema,
  eInvoiceStateSchema,
  type Invoice,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { readEInvoice } from '@billjack/domain/e-invoice';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createContact,
  errorOf,
  finalize,
  organization,
  readInvoice,
  readyDraft,
  setBank,
  setCompany,
  setUpCompany,
  startInvoicesBed,
  type InvoicesBed,
  type TestContact,
} from './testing.ts';

let t: InvoicesBed;
let holzwerk: TestContact;
/** Finalized while the company had no telephone number. */
let withoutPhone: Invoice;
/** Finalized after the telephone number was entered. */
let invoice: Invoice;

const state = async (id: string, session = t.sessions.readonly) => {
  const response = await t.call('GET', `/${id}/e-invoice`, { session });
  expect(response.status).toBe(200);
  return eInvoiceStateSchema.parse(await response.json());
};

beforeAll(async () => {
  t = await startInvoicesBed();
  const a = t.bed.workspaces.a;
  await setUpCompany(t, a);
  await setUpCompany(t, t.bed.workspaces.b);
  await setBank(t, a, { iban: 'DE89370400440532013000', bic: null, holder: 'Jana Petersen' });
  holzwerk = await createContact(t, a, organization({ number: 'K-1001' }));
  withoutPhone = await readInvoice(
    await finalize(t, t.sessions.owner, await readyDraft(t, t.sessions.owner, holzwerk.id)),
  );
  await setCompany(t, a, { phone: '0431 000000' });
  const draft = await readyDraft(t, t.sessions.owner, holzwerk.id, {
    subject: 'Website-Pflege <März> & Hosting',
  });
  invoice = await readInvoice(await finalize(t, t.sessions.owner, draft));
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

describe('e-invoice', () => {
  it('names what is missing and writes nothing', async () => {
    // The sender frozen with the invoice has no telephone number (XRechnung BR-DE-6); entering
    // one later does not change a finalized invoice.
    expect(await state(withoutPhone.id)).toEqual({
      eInvoice: null,
      missing: ['issuer_phone'],
      unsupported: null,
    });
    const refused = await t.call('POST', `/${withoutPhone.id}/e-invoice`, {
      session: t.sessions.member,
    });
    expect(refused.status).toBe(422);
    expect(await errorOf(refused)).toMatchObject({
      code: 'E_INVOICE_INCOMPLETE',
      details: { missing: ['issuer_phone'] },
    });
    const rows = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db.select().from(schema.invoiceEInvoices),
    );
    expect(rows).toEqual([]);
  });

  it('writes the XML once – two requests at once give one file – with the invoice sums', async () => {
    expect(await state(invoice.id)).toEqual({ eInvoice: null, missing: [], unsupported: null });
    const [a, b] = await Promise.all([
      t.call('POST', `/${invoice.id}/e-invoice`, { session: t.sessions.member }),
      t.call('POST', `/${invoice.id}/e-invoice`, { session: t.sessions.member }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    const first = eInvoiceSchema.parse(await a.json());
    const second = eInvoiceSchema.parse(await b.json());
    expect(first.id).toBe(second.id);
    expect(first).toMatchObject({
      invoiceId: invoice.id,
      format: 'xrechnung_cii',
      formatVersion: '3.0',
      officiallyValidated: false,
    });
    expect(first.file.mime).toBe('application/xml');

    const download = await t.call('GET', `/${invoice.id}/e-invoice/xml`, {
      session: t.sessions.readonly,
    });
    expect(download.status).toBe(200);
    expect(download.headers.get('content-disposition')).toContain('attachment');
    const xml = await download.text();
    expect(xml).toContain('Website-Pflege &lt;März&gt; &amp; Hosting');
    // Read back with the e-invoice reader.
    const read = readEInvoice(xml);
    if (!read.ok) throw new Error(`not read: ${read.reason}`);
    expect(read.invoice.number).toBe(invoice.number);
    expect(read.invoice.totals).toEqual({
      lineTotalCents: invoice.subtotalCents,
      allowanceTotalCents: invoice.totalDiscountCents,
      chargeTotalCents: 0,
      taxBasisCents: invoice.netCents,
      taxCents: invoice.taxCents,
      grandTotalCents: invoice.grossCents,
      prepaidCents: 0,
      roundingCents: null,
      duePayableCents: invoice.grossCents,
    });
    expect(read.invoice.lines.map((line) => line.netCents)).toEqual(
      invoice.items.map((entry) => entry.netCents),
    );

    const [event] = (
      await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
        ctx.db
          .select()
          .from(schema.outboxEvents)
          .where(
            and(
              eq(schema.outboxEvents.workspaceId, ctx.workspaceId),
              eq(schema.outboxEvents.type, eInvoiceEvents.EInvoiceCreated.type),
            ),
          ),
      )
    ).map((row) => row.payload);
    expect(event).toEqual({
      eInvoiceId: first.id,
      invoiceId: invoice.id,
      format: 'xrechnung_cii',
      fileId: first.file.id,
    });
  });

  it('never calculates again: a later change of the company leaves the stored XML as it was', async () => {
    const before = await (
      await t.call('GET', `/${invoice.id}/e-invoice/xml`, { session: t.sessions.owner })
    ).text();
    await setCompany(t, t.bed.workspaces.a, { phone: '0431 999999', name: 'Anderer Name' });
    const again = await t.call('POST', `/${invoice.id}/e-invoice`, { session: t.sessions.owner });
    expect(again.status).toBe(200);
    const after = await (
      await t.call('GET', `/${invoice.id}/e-invoice/xml`, { session: t.sessions.owner })
    ).text();
    expect(after).toBe(before);
    expect((await state(invoice.id)).eInvoice?.id).toBe(
      eInvoiceSchema.parse(await again.json()).id,
    );
  });

  it('a draft gets none; roles and workspaces: 401, read-only 403, foreign 404', async () => {
    const draft = await readyDraft(t, t.sessions.owner, holzwerk.id);
    expect((await state(draft.id)).unsupported).toBe('not_finalized');
    const refused = await t.call('POST', `/${draft.id}/e-invoice`, { session: t.sessions.owner });
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toMatchObject({
      code: 'E_INVOICE_UNSUPPORTED',
      details: { reason: 'not_finalized' },
    });
    expect(
      (await t.call('GET', `/${draft.id}/e-invoice/xml`, { session: t.sessions.owner })).status,
    ).toBe(404);

    expect((await t.call('POST', `/${invoice.id}/e-invoice`)).status).toBe(401);
    expect(
      (await t.call('POST', `/${invoice.id}/e-invoice`, { session: t.sessions.readonly })).status,
    ).toBe(403);
    for (const path of ['/e-invoice', '/e-invoice/xml']) {
      expect(
        (await t.call('GET', `/${invoice.id}${path}`, { session: t.sessions.ownerB })).status,
      ).toBe(404);
    }
    expect(
      (await t.call('POST', `/${invoice.id}/e-invoice`, { session: t.sessions.ownerB })).status,
    ).toBe(404);
    expect(
      (await t.call('GET', '/not-an-id/e-invoice', { session: t.sessions.owner })).status,
    ).toBe(400);
  });
});
