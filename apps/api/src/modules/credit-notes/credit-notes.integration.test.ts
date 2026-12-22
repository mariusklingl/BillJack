// Corrections of invoices against a real PostgreSQL: cancellation in one step,
// partial corrections from draft to finalized, the effect on the open amount and the refund due
// (R-KOR-01 … R-KOR-07), access, isolation, events and audit entries.
import {
  correctionCheckResponseSchema,
  correctionIncompleteDetailsSchema,
  correctionListResponseSchema,
  correctionSourceSchema,
  correctionTotalExceededDetailsSchema,
  type CorrectionDraftContent,
  type Invoice,
} from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listAuditEntries } from '../../kernel/index.ts';
import * as invoices from '../invoices/public.ts';
import * as corrections from './public.ts';
import {
  createCustomer,
  errorOf,
  finalizedInvoice,
  getInvoice,
  item,
  pay,
  readInvoice,
  setUpCompany,
  startCorrectionsBed,
  type CorrectionsBed,
} from './testing.ts';

let t: CorrectionsBed;
let customer: string;

const owner = () => t.sessions.owner;

beforeAll(async () => {
  t = await startCorrectionsBed();
  await setUpCompany(t, t.bed.workspaces.a);
  customer = await createCustomer(t, t.bed.workspaces.a);
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

const cancel = (invoice: Invoice, reason = 'Rechnung doppelt gestellt', session = owner()) =>
  t.call('POST', '/cancel', { session, body: { invoiceId: invoice.id, reason } });

const newDraft = async (invoice: Invoice): Promise<Invoice> =>
  readInvoice(await t.call('POST', '', { session: owner(), body: { invoiceId: invoice.id } }), 201);

const content = (draft: Invoice, change: Partial<CorrectionDraftContent> = {}) => ({
  reason: 'Eine Stunde zu viel berechnet',
  invoiceDate: draft.invoiceDate,
  subject: draft.subject,
  headerText: draft.headerText,
  footerText: draft.footerText,
  items: draft.items.map((line) => ({
    position: line.position,
    quantityMilli: -line.quantityMilli,
    unitPriceCents: line.unitPriceCents,
  })),
  ...change,
});

const save = async (draft: Invoice, change: Partial<CorrectionDraftContent> = {}) =>
  readInvoice(
    await t.call('PUT', `/${draft.id}`, {
      session: owner(),
      body: { revision: draft.revision, content: content(draft, change) },
    }),
  );

const finalize = (draft: Invoice) =>
  t.call('POST', `/${draft.id}/finalize`, { session: owner(), body: { revision: draft.revision } });

const eventsOf = (entityId: string, type?: string) =>
  t.inA((ctx) =>
    ctx.db
      .select()
      .from(schema.outboxEvents)
      .where(
        and(
          eq(schema.outboxEvents.entityId, entityId),
          type ? eq(schema.outboxEvents.type, type) : undefined,
        ),
      )
      .orderBy(asc(schema.outboxEvents.occurredAt)),
  );

/** The SQLSTATE of a database error, wrapped by the ORM or not. */
function sqlStateOf(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    if ('code' in current && typeof current.code === 'string') return current.code;
    current = current.cause;
  }
  return undefined;
}

const sequenceOf = (number: string | null): number => Number(/(\d+)$/.exec(number ?? '')?.[1]);

describe('cancellation (Storno)', () => {
  it('R-KOR-03, R-KOR-05, R-KOR-06: of an open invoice – both documents settled, no money moves', async () => {
    const invoice = await finalizedInvoice(t, customer);
    const storno = await readInvoice(await cancel(invoice), 201);
    expect(storno).toMatchObject({
      kind: 'correction',
      status: 'paid',
      grossCents: -25500,
      openCents: 0,
      dueDate: null,
      correction: {
        invoiceId: invoice.id,
        invoiceNumber: invoice.number,
        invoiceDate: '2027-03-01',
        kind: 'cancellation',
        reason: 'Rechnung doppelt gestellt',
      },
    });
    expect(storno.number).toMatch(/^RK-\d+$/);
    expect(storno.items).toEqual([
      expect.objectContaining({
        position: 1,
        quantityMilli: -3000,
        unitPriceCents: 8500,
        grossCents: -25500,
      }),
    ]);
    const after = await getInvoice(t, invoice.id);
    expect(after).toMatchObject({ status: 'cancelled', openCents: 0, isOverdue: false });

    // R-KOR-06: nothing was received and nothing is owed back – the EÜR has nothing to count.
    const [finalized] = await eventsOf(storno.id, 'correction.finalized');
    expect(finalized?.payload).toEqual({
      correctionId: storno.id,
      invoiceId: invoice.id,
      correctionKind: 'cancellation',
      invoiceDate: '2027-03-05',
      creditedCents: 25500,
      invoiceOpenCents: 0,
      invoiceStatus: 'cancelled',
      refundDueCents: 0,
    });
    expect((await eventsOf(invoice.id, 'invoice.cancelled')).map((e) => e.payload)).toEqual([
      { invoiceId: invoice.id, number: invoice.number, correctionId: storno.id },
    ]);
    expect(await eventsOf(invoice.id, 'invoice.paid')).toEqual([]);
  });

  it('R-KOR-05: of a paid invoice – the whole amount is owed back and a refund can be allocated', async () => {
    const invoice = await finalizedInvoice(t, customer);
    await pay(t, invoice.id, 25500);
    const storno = await readInvoice(await cancel(invoice), 201);
    expect(storno).toMatchObject({ status: 'open', openCents: -25500 });
    expect(await getInvoice(t, invoice.id)).toMatchObject({ status: 'cancelled', openCents: 0 });

    // The allocation module allocates the bank transfer back to the customer.
    const partly = await t.inA((ctx) => corrections.applyRefund(ctx, storno.id, 10000));
    expect(partly).toMatchObject({ status: 'partially_paid', openCents: -15500 });
    await expect(
      t.inA((ctx) => corrections.applyRefund(ctx, storno.id, 15501)),
    ).rejects.toMatchObject({ code: 'CORRECTION_REFUND_EXCEEDED' });
    const settled = await t.inA((ctx) => corrections.applyRefund(ctx, storno.id, 15500));
    expect(settled).toMatchObject({ status: 'paid', openCents: 0 });
    const reverted = await t.inA((ctx) => corrections.revertRefund(ctx, storno.id, 25500));
    expect(reverted).toMatchObject({ status: 'open', openCents: -25500 });
    await expect(t.inA((ctx) => corrections.revertRefund(ctx, storno.id, 1))).rejects.toMatchObject(
      { code: 'CORRECTION_REFUND_EXCEEDED' },
    );
    expect((await eventsOf(storno.id, 'correction.refund_changed')).map((e) => e.payload)).toEqual([
      {
        correctionId: storno.id,
        invoiceId: invoice.id,
        refundDueCents: 15500,
        status: 'partially_paid',
      },
      { correctionId: storno.id, invoiceId: invoice.id, refundDueCents: 0, status: 'paid' },
      { correctionId: storno.id, invoiceId: invoice.id, refundDueCents: 25500, status: 'open' },
    ]);
  });

  it('R-KOR-05: of a partly paid invoice – first the open amount, the rest owed back', async () => {
    const invoice = await finalizedInvoice(t, customer);
    await pay(t, invoice.id, 10000);
    const storno = await readInvoice(await cancel(invoice), 201);
    expect(storno.openCents).toBe(-10000);
    expect(await getInvoice(t, invoice.id)).toMatchObject({ status: 'cancelled', openCents: 0 });
  });

  it('R-KOR-07: a second cancellation is refused, and the cancellation is named at the invoice', async () => {
    const invoice = await finalizedInvoice(t, customer);
    const storno = await readInvoice(await cancel(invoice), 201);
    const again = await cancel(invoice);
    expect(again.status).toBe(409);
    expect((await errorOf(again)).code).toBe('INVOICE_ALREADY_CANCELLED');

    const listed = correctionListResponseSchema.parse(
      await (
        await t.call('GET', `?invoiceId=${invoice.id}`, { session: t.sessions.readonly })
      ).json(),
    );
    expect(listed.items.map((entry) => [entry.number, entry.invoiceNumber])).toEqual([
      [storno.number, invoice.number],
    ]);
    const created = await t.call('POST', '', { session: owner(), body: { invoiceId: invoice.id } });
    expect((await errorOf(created)).code).toBe('INVOICE_ALREADY_CANCELLED');
  });

  it('R-KOR-01: a correction of a draft or of a correction is refused', async () => {
    const invoice = await finalizedInvoice(t, customer);
    const storno = await readInvoice(await cancel(invoice), 201);
    const ofCorrection = await cancel(storno);
    expect(ofCorrection.status).toBe(409);
    expect((await errorOf(ofCorrection)).code).toBe('CORRECTION_OF_CORRECTION');
    const draftOfCorrection = await t.call('POST', '', {
      session: owner(),
      body: { invoiceId: storno.id },
    });
    expect((await errorOf(draftOfCorrection)).code).toBe('CORRECTION_OF_CORRECTION');

    const draft = await t.inA((ctx) =>
      invoices.createDraft(
        ctx,
        {
          contactId: customer,
          recipient: null,
          placeOfSupply: 'DE',
          invoiceDate: null,
          serviceDate: null,
          servicePeriodStart: null,
          servicePeriodEnd: null,
          paymentTermDays: null,
          reference: null,
          subject: null,
          headerText: null,
          footerText: null,
          items: [item()],
          totalDiscount: null,
        },
        'blank',
      ),
    );
    const ofDraft = await cancel(draft);
    expect(ofDraft.status).toBe(409);
    expect((await errorOf(ofDraft)).code).toBe('INVOICE_NOT_FINALIZED');
  });

  it('R-KOR-01, R-KU-02: the PDF names number and date of the invoice and carries the notice', async () => {
    const invoice = await finalizedInvoice(t, customer);
    t.renderer.documents.length = 0;
    const storno = await readInvoice(await cancel(invoice), 201);
    const [document] = t.renderer.documents;
    expect(document).toMatchObject({
      kind: 'correction',
      number: storno.number,
      correction: {
        kind: 'cancellation',
        invoiceNumber: invoice.number,
        invoiceDate: '2027-03-01',
        reason: 'Rechnung doppelt gestellt',
      },
      recipient: { name: 'Tischlerei Holzwerk GmbH' },
      service: { date: '2027-02-26' },
      grossCents: -25500,
      notices: ['Steuerfreie Leistung nach § 19 Abs. 1 UStG (Kleinunternehmerregelung).'],
    });
    const pdf = await t.call('GET', `/${storno.id}/pdf?download=1`, {
      session: t.sessions.readonly,
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect(pdf.headers.get('content-disposition')).toContain('attachment');
    expect(pdf.headers.get('content-disposition')).toContain('Stornorechnung');
    expect(storno.pdf?.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('R-NUM-02: a failing PDF finalizes nothing and uses no number', async () => {
    const invoice = await finalizedInvoice(t, customer);
    const before = correctionSourceSchema.parse(
      await (await t.call('GET', `/source?invoiceId=${invoice.id}`, { session: owner() })).json(),
    ).numberPreview;
    t.renderer.fail = true;
    try {
      const response = await cancel(invoice);
      expect(response.status).toBe(502);
      expect((await errorOf(response)).code).toBe('INVOICE_PDF_FAILED');
    } finally {
      t.renderer.fail = false;
    }
    expect(await getInvoice(t, invoice.id)).toMatchObject({ status: 'open', openCents: 25500 });
    const storno = await readInvoice(await cancel(invoice), 201);
    expect(storno.number).toBe(before);
  });

  it('R-KOR-02: lückenlose Nummern – two cancellations of different invoices at once', async () => {
    const first = await finalizedInvoice(t, customer);
    const second = await finalizedInvoice(t, customer);
    const responses = await Promise.all([cancel(first), cancel(second)]);
    const numbers = (await Promise.all(responses.map((r) => readInvoice(r, 201)))).map((c) =>
      sequenceOf(c.number),
    );
    expect(numbers.sort((a, b) => a - b)[1]).toBe((numbers[0] ?? 0) + 1);
  });

  it('R-KOR-07: two cancellations of the same invoice at once – one wins, one is refused', async () => {
    const invoice = await finalizedInvoice(t, customer);
    const responses = await Promise.all([cancel(invoice), cancel(invoice)]);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    const refused = responses.find((r) => r.status === 409);
    expect(refused && (await errorOf(refused)).code).toBe('INVOICE_ALREADY_CANCELLED');
  });

  it('refuses a date before the invoice and an empty reason', async () => {
    const invoice = await finalizedInvoice(t, customer);
    const early = await t.call('POST', '/cancel', {
      session: owner(),
      body: { invoiceId: invoice.id, reason: 'Falsch', invoiceDate: '2027-02-28' },
    });
    expect(early.status).toBe(422);
    const error = await errorOf(early);
    expect(error.code).toBe('CORRECTION_INCOMPLETE');
    expect(correctionIncompleteDetailsSchema.parse(error.details)).toEqual({
      findings: [{ code: 'invoice_date_before_invoice', severity: 'blocker', path: 'invoiceDate' }],
    });
    const empty = await cancel(invoice, '   ');
    expect(empty.status).toBe(400);
  });
});

describe('partial correction', () => {
  it('R-KOR-04, R-KOR-05: draft → check → finalize lowers the open amount of the invoice', async () => {
    const invoice = await finalizedInvoice(t, customer, {
      items: [
        item(),
        item({ name: 'Domain', quantityMilli: 1000, unit: 'Jahr', unitPriceCents: 1200 }),
      ],
    });
    const draft = await newDraft(invoice);
    expect(draft).toMatchObject({
      kind: 'correction',
      status: 'draft',
      number: null,
      grossCents: -26700,
      correction: { kind: 'partial', invoiceNumber: invoice.number, reason: null },
    });
    expect(draft.items.map((line) => line.name)).toEqual(['Website-Pflege', 'Domain']);

    // One hour less: 3 × 85,00 € → credit 1 × 85,00 €; the domain stays.
    const saved = await save(draft, {
      items: [{ position: 1, quantityMilli: 1000, unitPriceCents: 8500 }],
    });
    expect(saved).toMatchObject({ revision: draft.revision + 1, grossCents: -8500 });
    const check = correctionCheckResponseSchema.parse(
      await (await t.call('GET', `/${draft.id}/check`, { session: owner() })).json(),
    );
    expect(check).toMatchObject({
      ready: true,
      findings: [],
      effect: {
        creditedCents: 8500,
        invoiceOpenBeforeCents: 26700,
        invoiceOpenAfterCents: 18200,
        invoiceStatusAfter: 'open',
        refundDueCents: 0,
      },
    });
    const finalized = await readInvoice(await finalize(saved));
    expect(finalized).toMatchObject({ status: 'paid', openCents: 0, grossCents: -8500 });
    expect(finalized.number).toBe(check.numberPreview);
    expect(await getInvoice(t, invoice.id)).toMatchObject({ status: 'open', openCents: 18200 });

    // R-KOR-02: finalized means immutable – through the API and in the database.
    const edit = await t.call('PUT', `/${draft.id}`, {
      session: owner(),
      body: { revision: finalized.revision, content: content(finalized) },
    });
    expect((await errorOf(edit)).code).toBe('IMMUTABLE');
    let state: string | undefined;
    try {
      await t.inA((ctx) =>
        ctx.db
          .update(schema.invoices)
          .set({ correctionReason: 'Anders' })
          .where(eq(schema.invoices.id, draft.id)),
      );
    } catch (error) {
      state = sqlStateOf(error);
    }
    expect(state).toBe('BJ001');
    // A repeated finalize returns the correction instead of a second number.
    expect((await readInvoice(await finalize(saved))).number).toBe(finalized.number);
  });

  it('R-KOR-05: on a paid invoice a partial correction leaves a refund due', async () => {
    const invoice = await finalizedInvoice(t, customer);
    await pay(t, invoice.id, 25500);
    const draft = await save(await newDraft(invoice), {
      items: [{ position: 1, quantityMilli: 1000, unitPriceCents: 8500 }],
    });
    const finalized = await readInvoice(await finalize(draft));
    expect(finalized).toMatchObject({ status: 'open', openCents: -8500 });
    expect(await getInvoice(t, invoice.id)).toMatchObject({ status: 'paid', openCents: 0 });
  });

  it('R-KOR-04: corrections that credit everything cancel the invoice; more is refused', async () => {
    const invoice = await finalizedInvoice(t, customer);
    const first = await save(await newDraft(invoice), {
      items: [{ position: 1, quantityMilli: 1000, unitPriceCents: 8500 }],
    });
    await readInvoice(await finalize(first));

    // A second draft that credits all three hours again passes the total.
    const second = await save(await newDraft(invoice), {
      items: [{ position: 1, quantityMilli: 3000, unitPriceCents: 8500 }],
    });
    const check = correctionCheckResponseSchema.parse(
      await (await t.call('GET', `/${second.id}/check`, { session: owner() })).json(),
    );
    expect(check.ready).toBe(false);
    expect(check.findings.map((f) => f.code)).toEqual(['item_already_credited']);

    const rest = await save(second, {
      items: [{ position: 1, quantityMilli: 2000, unitPriceCents: 8500 }],
    });
    expect(await readInvoice(await finalize(rest))).toMatchObject({ grossCents: -17000 });
    expect(await getInvoice(t, invoice.id)).toMatchObject({ status: 'cancelled', openCents: 0 });

    const third = await t.call('POST', '', { session: owner(), body: { invoiceId: invoice.id } });
    expect((await errorOf(third)).code).toBe('INVOICE_ALREADY_CANCELLED');
    const storno = await cancel(invoice);
    expect((await errorOf(storno)).code).toBe('INVOICE_ALREADY_CANCELLED');
  });

  it('R-KOR-04: two corrections finalized at once never credit more than the invoice', async () => {
    const invoice = await finalizedInvoice(t, customer);
    // Each credits two of the three hours: one alone fits, both together do not.
    const twoHours = [{ position: 1, quantityMilli: 2000, unitPriceCents: 8500 }];
    const a = await save(await newDraft(invoice), { items: twoHours });
    const b = await save(await newDraft(invoice), { items: twoHours });
    const responses = await Promise.all([finalize(a), finalize(b)]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 422]);
    const refused = responses.find((r) => r.status === 422);
    if (!refused) throw new Error('nothing refused');
    const error = await errorOf(refused);
    expect(error.code).toBe('CORRECTION_INCOMPLETE');
    expect(correctionIncompleteDetailsSchema.parse(error.details)).toEqual({
      findings: [
        { code: 'item_already_credited', severity: 'blocker', path: 'items.0.quantityMilli' },
      ],
    });
    expect(await getInvoice(t, invoice.id)).toMatchObject({ status: 'open', openCents: 8500 });
  });

  it('R-KOR-04: CORRECTION_TOTAL_EXCEEDED names what is left and what was asked', async () => {
    // A deduction line: crediting both positive lines in full passes the invoice total.
    const invoice = await finalizedInvoice(t, customer, {
      items: [item(), item({ name: 'Anzahlung', quantityMilli: 1000, unitPriceCents: -5500 })],
    });
    const draft = await newDraft(invoice);
    expect(draft.items).toEqual([]);
    const saved = await save(draft, {
      items: [{ position: 1, quantityMilli: 3000, unitPriceCents: 8500 }],
    });
    const response = await finalize(saved);
    expect(response.status).toBe(409);
    const error = await errorOf(response);
    expect(error.code).toBe('CORRECTION_TOTAL_EXCEEDED');
    expect(correctionTotalExceededDetailsSchema.parse(error.details)).toEqual({
      correctableCents: 20000,
      creditedCents: 25500,
    });
  });

  it('COR-02: finalizing without a reason is refused with the findings', async () => {
    const invoice = await finalizedInvoice(t, customer);
    const draft = await save(await newDraft(invoice), { reason: null });
    const response = await finalize(draft);
    expect(response.status).toBe(422);
    const error = await errorOf(response);
    expect(error.code).toBe('CORRECTION_INCOMPLETE');
    expect(correctionIncompleteDetailsSchema.parse(error.details)).toEqual({
      findings: [{ code: 'reason_missing', severity: 'blocker', path: 'reason' }],
    });
  });

  it('a cancellation after a partial correction is refused – correct the rest instead', async () => {
    const invoice = await finalizedInvoice(t, customer);
    await readInvoice(
      await finalize(
        await save(await newDraft(invoice), {
          items: [{ position: 1, quantityMilli: 1000, unitPriceCents: 8500 }],
        }),
      ),
    );
    const source = correctionSourceSchema.parse(
      await (
        await t.call('GET', `/source?invoiceId=${invoice.id}`, { session: t.sessions.readonly })
      ).json(),
    );
    expect(source).toMatchObject({
      creditedCents: 8500,
      correctableCents: 17000,
      cancelBlocker: 'invoice_corrected',
      items: [
        expect.objectContaining({ position: 1, creditedAmountCents: 8500, correctable: true }),
      ],
    });
    const response = await cancel(invoice);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe('INVOICE_ALREADY_CORRECTED');
  });

  it('keeps a selection past a limit in the draft, refuses an unknown item, detects a stale revision', async () => {
    const invoice = await finalizedInvoice(t, customer);
    const draft = await newDraft(invoice);
    const kept = await save(draft, {
      items: [{ position: 1, quantityMilli: 4000, unitPriceCents: 8500 }],
    });
    expect(kept.items[0]).toMatchObject({ quantityMilli: -4000 });

    const unknown = await t.call('PUT', `/${draft.id}`, {
      session: owner(),
      body: {
        revision: kept.revision,
        content: content(kept, {
          items: [{ position: 7, quantityMilli: 1000, unitPriceCents: 1 }],
        }),
      },
    });
    expect(unknown.status).toBe(400);
    expect(await errorOf(unknown)).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: { issues: [{ path: 'content.items.0.position' }] },
    });

    const stale = await t.call('PUT', `/${draft.id}`, {
      session: owner(),
      body: { revision: draft.revision, content: content(kept) },
    });
    expect((await errorOf(stale)).code).toBe('INVOICE_DRAFT_STALE');
  });

  it('a draft can be discarded and previewed as PDF; the invoice stays as it was', async () => {
    const invoice = await finalizedInvoice(t, customer);
    const draft = await newDraft(invoice);
    const pdf = await t.call('GET', `/${draft.id}/pdf`, { session: owner() });
    expect(pdf.status).toBe(200);
    expect(t.renderer.documents.at(-1)).toMatchObject({ kind: 'correction', number: null });
    expect((await t.call('DELETE', `/${draft.id}`, { session: owner() })).status).toBe(204);
    expect((await t.call('GET', `/${draft.id}`, { session: owner() })).status).toBe(404);
    expect((await eventsOf(draft.id, 'invoice.draft_discarded')).map((e) => e.payload)).toEqual([
      { invoiceId: draft.id, kind: 'correction' },
    ]);
    expect(await getInvoice(t, invoice.id)).toMatchObject({ status: 'open', openCents: 25500 });
  });
});

describe('list', () => {
  it('shows drafts, refunds due and settled corrections in their tabs, page by page', async () => {
    const invoice = await finalizedInvoice(t, customer);
    await pay(t, invoice.id, 25500);
    const refund = await readInvoice(await cancel(invoice), 201);
    const other = await finalizedInvoice(t, customer);
    const draft = await newDraft(other);

    const tab = async (name: string) =>
      correctionListResponseSchema
        .parse(
          await (
            await t.call('GET', `?tab=${name}&limit=200`, { session: t.sessions.readonly })
          ).json(),
        )
        .items.map((entry) => entry.id);
    expect(await tab('refund_due')).toContain(refund.id);
    expect(await tab('settled')).not.toContain(refund.id);
    expect(await tab('draft')).toContain(draft.id);
    const all = correctionListResponseSchema.parse(
      await (await t.call('GET', '?limit=1', { session: t.sessions.readonly })).json(),
    );
    expect(all.items).toHaveLength(1);
    expect(all.items[0]).toMatchObject({ status: 'draft' });
    const next = await t.call('GET', `?limit=1&cursor=${all.nextCursor ?? ''}`, {
      session: t.sessions.readonly,
    });
    expect(next.status).toBe(200);
    const refundItem = correctionListResponseSchema
      .parse(
        await (
          await t.call('GET', `?invoiceId=${invoice.id}`, { session: t.sessions.readonly })
        ).json(),
      )
      .items.at(0);
    expect(refundItem).toMatchObject({ refundDueCents: 25500, grossCents: -25500 });
    const wrongCursor = await t.call('GET', `?tab=draft&cursor=${all.nextCursor ?? ''}`, {
      session: t.sessions.readonly,
    });
    expect(wrongCursor.status).toBe(400);
  });

  it('public.ts: lists the corrections of an invoice and reads one', async () => {
    const invoice = await finalizedInvoice(t, customer);
    const storno = await readInvoice(await cancel(invoice), 201);
    const listed = await t.inA((ctx) => corrections.listCorrectionsOf(ctx, invoice.id));
    expect(listed.map((c) => c.id)).toEqual([storno.id]);
    expect(await t.inA((ctx) => corrections.getCorrection(ctx, storno.id))).toMatchObject({
      id: storno.id,
    });
    expect(await t.inA((ctx) => corrections.getCorrection(ctx, invoice.id))).toBeNull();
  });
});

describe('payments on corrected invoices (invoices/public.ts)', () => {
  it('R-KOR-05: a payment never lifts the open amount above what is left after the corrections', async () => {
    const invoice = await finalizedInvoice(t, customer);
    await pay(t, invoice.id, 25500);
    await readInvoice(
      await finalize(
        await save(await newDraft(invoice), {
          items: [{ position: 1, quantityMilli: 1000, unitPriceCents: 8500 }],
        }),
      ),
    );
    // Taking a payment back: at most up to 170,00 € (255,00 € − 85,00 € credited).
    await expect(
      t.inA((ctx) => invoices.revertPayment(ctx, invoice.id, 17001)),
    ).rejects.toMatchObject({ code: 'INVOICE_OPEN_AMOUNT_EXCEEDED' });
    expect(await t.inA((ctx) => invoices.revertPayment(ctx, invoice.id, 17000))).toMatchObject({
      status: 'open',
      openCents: 17000,
    });
  });

  it('a payment on a correction is refused – refunds go through applyRefund', async () => {
    const invoice = await finalizedInvoice(t, customer);
    await pay(t, invoice.id, 25500);
    const storno = await readInvoice(await cancel(invoice), 201);
    await expect(t.inA((ctx) => invoices.applyPayment(ctx, storno.id, 100))).rejects.toMatchObject({
      code: 'INVOICE_IS_CORRECTION',
    });
    // A cancelled invoice takes no further payment.
    await expect(t.inA((ctx) => invoices.applyPayment(ctx, invoice.id, 1))).rejects.toMatchObject({
      code: 'INVOICE_OPEN_AMOUNT_EXCEEDED',
    });
  });
});

describe('access', () => {
  const routes = (id: string, invoiceId: string): [string, string, unknown?][] => [
    ['GET', ''],
    ['GET', `/source?invoiceId=${invoiceId}`],
    ['POST', '/cancel', { invoiceId, reason: 'Falsch' }],
    ['POST', '', { invoiceId }],
    ['GET', `/${id}`],
    [
      'PUT',
      `/${id}`,
      {
        revision: 1,
        content: {
          reason: null,
          invoiceDate: null,
          subject: null,
          headerText: null,
          footerText: null,
          items: [],
        },
      },
    ],
    ['DELETE', `/${id}`],
    ['GET', `/${id}/check`],
    ['POST', `/${id}/finalize`, { revision: 1 }],
    ['GET', `/${id}/pdf`],
  ];

  it('answers 401 without a session on every route', async () => {
    for (const [method, path, body] of routes(uuidv7(), uuidv7())) {
      const response = await t.call(method, path, { body });
      expect(response.status, `${method} ${path}`).toBe(401);
    }
  });

  it('lets readonly read and refuses every change with 403', async () => {
    const invoice = await finalizedInvoice(t, customer);
    const draft = await newDraft(invoice);
    for (const [method, path, body] of routes(draft.id, invoice.id)) {
      const response = await t.call(method, path, { session: t.sessions.readonly, body });
      expect(response.status, `${method} ${path}`).toBe(method === 'GET' ? 200 : 403);
    }
  });

  it('answers 404 for a correction or invoice of another workspace – on every route', async () => {
    const invoice = await finalizedInvoice(t, customer);
    const draft = await newDraft(invoice);
    for (const [method, path, body] of routes(draft.id, invoice.id)) {
      if (path === '') continue;
      const response = await t.call(method, path, { session: t.sessions.ownerB, body });
      expect(response.status, `${method} ${path}`).toBe(404);
    }
    const foreignList = correctionListResponseSchema.parse(
      await (await t.call('GET', '', { session: t.sessions.ownerB })).json(),
    );
    expect(foreignList.items).toEqual([]);
  });

  it('answers 404 for an invoice ID on the correction routes and 400 for malformed input', async () => {
    const invoice = await finalizedInvoice(t, customer);
    expect((await t.call('GET', `/${invoice.id}`, { session: owner() })).status).toBe(404);
    expect((await t.call('GET', '/not-an-id', { session: owner() })).status).toBe(400);
    expect(
      (await t.call('POST', '/cancel', { session: owner(), body: { invoiceId: invoice.id } }))
        .status,
    ).toBe(400);
    expect((await t.call('GET', '?tab=everything', { session: owner() })).status).toBe(400);
  });

  // `settle()` dispatches every event of this file that is still waiting: give it time.
  it('writes the audit log: draft, finalizing, effect – without addresses or texts', async () => {
    const invoice = await finalizedInvoice(t, customer);
    const storno = await readInvoice(await cancel(invoice), 201);
    await t.bed.settle();
    const page = await t.inA((ctx) =>
      listAuditEntries(ctx, { entityType: 'invoice', entityId: storno.id }),
    );
    expect(page.items.map((entry) => entry.action).sort()).toEqual(
      ['correction.finalized', 'invoice.draft_created', 'invoice.finalized'].sort(),
    );
    expect(JSON.stringify(page.items)).not.toContain('Werftstraße');
    expect(JSON.stringify(page.items)).not.toContain('doppelt');
  }, 60_000);
});
