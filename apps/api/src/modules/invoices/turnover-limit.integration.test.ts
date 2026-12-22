// The turnover limit of the small-business regime against a real PostgreSQL (R-KU-04, R-KU-06,
// R-KU-07): the founding year is one calendar year, the check counts payments by the day they
// came in plus every open receivable, a year before above 25.000 € needs a confirmation, and a
// limit passed by payments puts an entry on the worklist. Invented data only.
import { invoiceCheckResponseSchema, type Invoice } from '@billjack/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TestWorkspace } from '../../kernel/testing/testbed.ts';
import {
  addTaxStatus,
  createContact,
  errorOf,
  finalize,
  item,
  organization,
  payInvoice,
  readInvoice,
  readyDraft,
  setCompany,
  startInvoicesBed,
  type InvoicesBed,
} from './testing.ts';
import { turnoverLimitWorkItems } from './work-items.ts';

let t: InvoicesBed;

beforeAll(async () => {
  t = await startInvoicesBed();
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

const check = async (invoice: Invoice, session: string) => {
  const response = await t.call('GET', `/${invoice.id}/check`, { session });
  expect(response.status).toBe(200);
  return invoiceCheckResponseSchema.parse(await response.json());
};

const workItems = (workspace: TestWorkspace) =>
  t.bed.inWorkspace(workspace, (ctx) => turnoverLimitWorkItems.load(ctx));

/** A finalized invoice of `invoiceDate` over `cents` (today is 2027-03-05). */
async function finalized(
  session: string,
  contactId: string,
  invoiceDate: string,
  cents: number,
): Promise<Invoice> {
  const draft = await readyDraft(t, session, contactId, {
    invoiceDate,
    serviceDate: invoiceDate,
    items: [item({ quantityMilli: 1000, unitPriceCents: cents })],
  });
  return readInvoice(
    await finalize(t, session, draft, {
      thresholdExceeded: true,
      dateBeforeLastReason: 'Nachtrag',
      priorYearOverLimit: true,
    }),
  );
}

describe('the founding year (workspace A, founded 01.03.2026)', () => {
  it('R-KU-04: in 2027 a business founded in 2026 is measured against 100.000 €', async () => {
    const a = t.bed.workspaces.a;
    await setCompany(t, a);
    await addTaxStatus(t, a, { validFrom: '2026-03-01', isFoundingYear: true });
    const customer = await createContact(t, a, organization());
    const draft = await readyDraft(t, t.sessions.owner, customer.id, {
      items: [item({ quantityMilli: 1000, unitPriceCents: 30_000_00 })],
    });
    const result = await check(draft, t.sessions.owner);
    // 2027 is not the founding year: 30.000 € of 100.000 € is below 80 %.
    expect(result.threshold).toMatchObject({ year: 2027, limitCents: 100_000_00, level: 'ok' });
    expect(result.findings.map((finding) => finding.code)).not.toContain('threshold_exceeded');
  });

  it('R-KU-04: an invoice dated in the founding year is still measured against 25.000 €', async () => {
    const a = t.bed.workspaces.a;
    const customer = await createContact(t, a, organization());
    const draft = await readyDraft(t, t.sessions.owner, customer.id, {
      invoiceDate: '2026-11-02',
      serviceDate: '2026-11-02',
      items: [item({ quantityMilli: 1000, unitPriceCents: 30_000_00 })],
    });
    const result = await check(draft, t.sessions.owner);
    expect(result.threshold).toMatchObject({
      year: 2026,
      limitCents: 25_000_00,
      level: 'exceeded',
    });
  });
});

describe('what counts towards the limit (workspace B, small business since 2026)', () => {
  let customer: string;
  let december: Invoice;
  const owner = () => t.sessions.ownerB;

  it('R-KU-07: an invoice of December 2026 still open in 2027 counts as an open receivable', async () => {
    const b = t.bed.workspaces.b;
    await setCompany(t, b);
    await addTaxStatus(t, b, { validFrom: '2026-01-01' });
    customer = (await createContact(t, b, organization())).id;
    december = await finalized(owner(), customer, '2026-12-15', 40_000_00);

    const march = await readyDraft(t, owner(), customer, {
      items: [item({ quantityMilli: 1000, unitPriceCents: 70_000_00 })],
    });
    const result = await check(march, owner());
    // Received in 2027: 0 + open receivables 40.000 + this invoice 70.000 = 110.000 € > 100.000 €.
    expect(result.threshold).toEqual({
      year: 2027,
      receivedCents: 0,
      openCents: 40_000_00,
      thisInvoiceCents: 70_000_00,
      totalCents: 110_000_00,
      limitCents: 100_000_00,
      level: 'exceeded',
    });
    expect(result.findings).toContainEqual({
      code: 'threshold_exceeded',
      severity: 'confirm',
      path: null,
      detail: { level: 'exceeded' },
    });
    // The open December invoice alone puts nothing on the worklist: only payments count.
    expect(await workItems(b)).toEqual([]);
  });

  it('R-KU-06: a payment of the December invoice received in 2027 counts as received in 2027', async () => {
    const b = t.bed.workspaces.b;
    await payInvoice(t, b, december.id, 40_000_00, '2027-01-20');
    const march = await readyDraft(t, owner(), customer, {
      items: [item({ quantityMilli: 1000, unitPriceCents: 10_000_00 })],
    });
    const result = await check(march, owner());
    expect(result.threshold).toMatchObject({
      receivedCents: 40_000_00,
      openCents: 0,
      thisInvoiceCents: 10_000_00,
      totalCents: 50_000_00,
      level: 'ok',
    });
  });

  it('R-KU-07: payments above the limit put "Umsatzgrenze überschritten" on the worklist', async () => {
    const b = t.bed.workspaces.b;
    const january = await finalized(owner(), customer, '2027-01-10', 60_000_00);
    await payInvoice(t, b, january.id, 60_000_00, '2027-02-01');
    // 40.000 + 60.000 = 100.000 €: at the limit, not above it.
    expect(await workItems(b)).toEqual([]);
    const february = await finalized(owner(), customer, '2027-02-10', 1);
    await payInvoice(t, b, february.id, 1, '2027-03-01');
    expect(await workItems(b)).toEqual([
      {
        key: 'invoices.turnover_limit:2027',
        kind: 'turnover_limit_exceeded',
        severity: 'urgent',
        title: 'Umsatzgrenze überschritten – Steuerstatus prüfen',
        detail: 'Vereinnahmt 2027: 100.000,01\u00a0€ bei einer Grenze von 100.000,00\u00a0€',
        href: '/settings/tax-status',
      },
    ]);
  });

  it('R-KU-07: BillJack does not change the tax status itself', async () => {
    const response = await t.bed.inWorkspace(t.bed.workspaces.b, (ctx) =>
      ctx.db.query.taxStatusPeriods.findMany(),
    );
    expect(response).toHaveLength(1);
    expect(response[0]?.regime).toBe('small_business');
  });

  it('R-KU-04: a year before above 25.000 € needs a confirmation in 2028', async () => {
    t.bed.clock.set('2028-01-10T09:30:00.000Z');
    try {
      const draft = await readyDraft(t, owner(), customer, {
        invoiceDate: '2028-01-10',
        serviceDate: '2028-01-10',
        items: [item({ quantityMilli: 1000, unitPriceCents: 500_00 })],
      });
      const finding = {
        code: 'prior_year_over_limit',
        severity: 'confirm',
        path: null,
        detail: { year: 2027, turnoverCents: 100_000_01 },
      };
      expect((await check(draft, owner())).findings).toContainEqual(finding);

      const refused = await finalize(t, owner(), draft, {});
      expect(refused.status).toBe(422);
      const error = await errorOf(refused);
      expect(error.code).toBe('INVOICE_ACKNOWLEDGEMENT_REQUIRED');
      expect(error.details).toEqual({ findings: [finding] });
      const done = await readInvoice(
        await finalize(t, owner(), draft, { priorYearOverLimit: true }),
      );
      expect(done.number).not.toBeNull();
    } finally {
      t.bed.clock.set('2027-03-05T09:30:00.000Z');
    }
  });
});
