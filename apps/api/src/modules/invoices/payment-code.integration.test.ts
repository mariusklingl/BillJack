// R-PAY-01 against a real PostgreSQL: the GiroCode switch of invoice drafts and the code drawn
// when finalizing. The code comes from the very snapshot the PDF prints; without a valid IBAN, on
// a total of 0, with the switch off, on drafts and on corrections there is none – and finalizing
// never fails because of it. Invented names; the IBAN is the published example IBAN.
import { invoiceSchema, type Invoice } from '@billjack/contracts';
import { epcAmount } from '@billjack/domain';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDraft } from './public.ts';
import {
  contentOf,
  createContact,
  errorOf,
  finalize,
  item,
  organization,
  readInvoice,
  readyDraft,
  setBank,
  setPaymentCodeDefault,
  setUpCompany,
  startInvoicesBed,
  type InvoicesBed,
  type TestContact,
} from './testing.ts';

const IBAN = 'DE89370400440532013000';
/** Same form, wrong check digits: the database takes it, the GiroCode does not. */
const WRONG_IBAN = 'DE88370400440532013000';

let t: InvoicesBed;
let holzwerk: TestContact;

const owner = () => t.sessions.owner;

beforeAll(async () => {
  t = await startInvoicesBed();
  const a = t.bed.workspaces.a;
  await setUpCompany(t, a);
  holzwerk = await createContact(t, a, organization({ number: 'K-1001' }));
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

beforeEach(async () => {
  await setBank(t, t.bed.workspaces.a, { iban: IBAN, bic: 'BJEXDE2KXXX', holder: 'Jana Petersen' });
  await setPaymentCodeDefault(t, t.bed.workspaces.a, true);
});

const newDraft = async (): Promise<Invoice> =>
  readInvoice(
    await t.call('POST', '', { session: owner(), body: { contactId: holzwerk.id } }),
    201,
  );

const save = (invoice: Invoice, content: Record<string, unknown>) =>
  t.call('PUT', `/${invoice.id}`, {
    session: owner(),
    body: { revision: invoice.revision, content },
  });

/** Finalizes and returns the invoice with the document and code the renderer was given. */
async function finalizeWithCode(invoice: Invoice) {
  const before = t.renderer.documents.length;
  const finalized = await readInvoice(await finalize(t, owner(), invoice));
  expect(t.renderer.documents).toHaveLength(before + 1);
  return {
    finalized,
    document: t.renderer.documents.at(-1)!,
    payload: t.renderer.paymentCodes.at(-1) ?? null,
  };
}

describe('R-PAY-01: the switch of a draft', () => {
  it('a new draft takes the setting of the workspace', async () => {
    expect((await newDraft()).paymentCode).toBe(true);
    await setPaymentCodeDefault(t, t.bed.workspaces.a, false);
    expect((await newDraft()).paymentCode).toBe(false);
  });

  it('saving with the switch changes it; saving without it keeps it', async () => {
    const draft = await newDraft();
    const off = await readInvoice(await save(draft, { ...contentOf(draft), paymentCode: false }));
    expect(off.paymentCode).toBe(false);
    const kept = await readInvoice(await save(off, { ...contentOf(off), subject: 'Wartung' }));
    expect(kept).toMatchObject({ paymentCode: false, subject: 'Wartung' });
    const on = await readInvoice(await save(kept, { ...contentOf(kept), paymentCode: true }));
    expect(on.paymentCode).toBe(true);
  });

  it('a switch that is no boolean is refused', async () => {
    const draft = await newDraft();
    const response = await save(draft, { ...contentOf(draft), paymentCode: 'ja' });
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe('VALIDATION_FAILED');
  });

  it('drafts other modules create (recurring invoices) take the setting (public.ts)', async () => {
    // `createRecurringDraft` and `createDraft` share one path; the recurring module only passes
    // content without the switch.
    const content = contentOf(await newDraft());
    await setPaymentCodeDefault(t, t.bed.workspaces.a, false);
    const plain = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      createDraft(ctx, content, 'recurring'),
    );
    expect(plain.paymentCode).toBe(false);
    const asked = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      createDraft(ctx, { ...content, paymentCode: true }, 'recurring'),
    );
    expect(asked.paymentCode).toBe(true);
  });

  it('a duplicate starts from the setting, not from its source', async () => {
    const source = await readyDraft(t, owner(), holzwerk.id, { paymentCode: false });
    expect(source.paymentCode).toBe(false);
    const copy = await readInvoice(
      await t.call('POST', `/${source.id}/duplicate`, { session: owner() }),
      201,
    );
    expect(copy.paymentCode).toBe(true);
  });

  it('R-RE-04: a finalized invoice keeps its switch', async () => {
    const { finalized } = await finalizeWithCode(await readyDraft(t, owner(), holzwerk.id));
    const response = await save(finalized, { ...contentOf(finalized), paymentCode: false });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe('IMMUTABLE');
    const read = invoiceSchema.parse(
      await (await t.call('GET', `/${finalized.id}`, { session: owner() })).json(),
    );
    expect(read.paymentCode).toBe(true);
  });
});

describe('R-PAY-01: finalizing draws the code from the printed snapshot', () => {
  it('amount, IBAN, BIC, holder and number are those of the document the PDF prints', async () => {
    const draft = await readyDraft(t, owner(), holzwerk.id, {
      // 2,5 × 85,50 € − 0,75 € = 213,00 €
      items: [item({ quantityMilli: 2500, unitPriceCents: 8550 })],
      totalDiscount: { type: 'amount', cents: 75 },
    });
    const { finalized, document, payload } = await finalizeWithCode(draft);
    expect(finalized.grossCents).toBe(21_300);
    expect(document.grossCents).toBe(finalized.grossCents);
    expect(payload).toBe(
      [
        'BCD',
        '002',
        '1',
        'SCT',
        'BJEXDE2KXXX',
        'Jana Petersen',
        IBAN,
        'EUR213.00',
        '',
        '',
        finalized.number,
      ].join('\n'),
    );
    const lines = payload!.split('\n');
    // From the same object: the snapshot handed to the renderer, and the frozen issuer.
    expect(lines[7]).toBe(epcAmount(document.grossCents));
    expect(lines[6]).toBe(document.issuer.bank!.iban);
    expect(lines[6]).toBe(finalized.issuer!.bank!.iban);
    expect(lines[10]).toBe(document.number);
  });

  it('the switch off → no code', async () => {
    const draft = await readyDraft(t, owner(), holzwerk.id, { paymentCode: false });
    expect((await finalizeWithCode(draft)).payload).toBeNull();
  });

  it('no bank account on the documents → no code, the invoice is finalized', async () => {
    await setBank(t, t.bed.workspaces.a, null);
    const { finalized, payload } = await finalizeWithCode(
      await readyDraft(t, owner(), holzwerk.id),
    );
    expect(payload).toBeNull();
    expect(finalized.number).not.toBeNull();
  });

  it('an IBAN with wrong check digits → no code, no error, the number is used', async () => {
    await setBank(t, t.bed.workspaces.a, { iban: WRONG_IBAN });
    const first = await finalizeWithCode(await readyDraft(t, owner(), holzwerk.id));
    expect(first.payload).toBeNull();
    expect(first.finalized.status).toBe('open');
    // The next invoice gets the next number: none was lost.
    await setBank(t, t.bed.workspaces.a, { iban: IBAN });
    const second = await finalizeWithCode(await readyDraft(t, owner(), holzwerk.id));
    expect(second.payload).not.toBeNull();
    const numberOf = (invoice: Invoice) => Number(/(\d+)$/u.exec(invoice.number!)![1]);
    expect(numberOf(second.finalized)).toBe(numberOf(first.finalized) + 1);
  });

  it('a total of 0 → no code', async () => {
    const draft = await readyDraft(t, owner(), holzwerk.id, {
      items: [item({ unitPriceCents: 0 })],
    });
    const { finalized, payload } = await finalizeWithCode(draft);
    expect(finalized.grossCents).toBe(0);
    expect(payload).toBeNull();
  });

  it('the PDF of a draft carries no code', async () => {
    const draft = await readyDraft(t, owner(), holzwerk.id);
    const before = t.renderer.paymentCodes.length;
    const response = await t.call('GET', `/${draft.id}/pdf`, { session: owner() });
    expect(response.status).toBe(200);
    expect(t.renderer.paymentCodes.slice(before)).toEqual([null]);
  });

  it('a failing renderer still rolls everything back (R-NUM-02)', async () => {
    const draft = await readyDraft(t, owner(), holzwerk.id);
    t.renderer.fail = true;
    try {
      const response = await finalize(t, owner(), draft);
      expect(response.status).toBe(502);
    } finally {
      t.renderer.fail = false;
    }
    // The code was handed over, the invoice stayed a draft.
    expect(t.renderer.paymentCodes.at(-1)).not.toBeNull();
    const read = invoiceSchema.parse(
      await (await t.call('GET', `/${draft.id}`, { session: owner() })).json(),
    );
    expect(read).toMatchObject({ status: 'draft', number: null, paymentCode: true });
  });
});
