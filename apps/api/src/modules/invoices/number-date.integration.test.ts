// The date of an invoice against a real PostgreSQL: R-NUM-03 – the date variables of the number
// are those of the invoice date, not of the day it is finalized; R-RE-08 – a new invoice is
// measured against the invoice with the latest date, not the one finalized last. Invented data.
import { invoiceCheckResponseSchema, type Invoice } from '@billjack/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { numbering } from '../../kernel/index.ts';
import {
  addTaxStatus,
  createContact,
  finalize,
  organization,
  readInvoice,
  readyDraft,
  setCompany,
  startInvoicesBed,
  type InvoicesBed,
} from './testing.ts';

let t: InvoicesBed;
let contactId: string;

beforeAll(async () => {
  t = await startInvoicesBed();
  await setCompany(t, t.bed.workspaces.a);
  await addTaxStatus(t, t.bed.workspaces.a, { validFrom: '2026-01-01' });
  await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
    numbering.change(ctx, 'invoice', { format: 'RE-%YYYY-%NUMBER', nextValue: 1001 }),
  );
  contactId = (await createContact(t, t.bed.workspaces.a, organization())).id;
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

const check = async (invoice: Invoice) => {
  const response = await t.call('GET', `/${invoice.id}/check`, { session: t.sessions.owner });
  expect(response.status).toBe(200);
  return invoiceCheckResponseSchema.parse(await response.json());
};

const finalized = async (invoiceDate: string, reason?: string): Promise<Invoice> => {
  const draft = await readyDraft(t, t.sessions.owner, contactId, {
    invoiceDate,
    serviceDate: invoiceDate,
  });
  return readInvoice(
    await finalize(t, t.sessions.owner, draft, reason ? { dateBeforeLastReason: reason } : {}),
  );
};

describe('R-NUM-03, R-RE-08: the invoice date decides', () => {
  it('R-NUM-03: an invoice of 30.12.2026 finalized on 02.01.2027 gets a number of 2026', async () => {
    t.bed.clock.set('2027-01-02T09:30:00.000Z');
    const draft = await readyDraft(t, t.sessions.owner, contactId, {
      invoiceDate: '2026-12-30',
      serviceDate: '2026-12-30',
    });
    expect((await check(draft)).numberPreview).toBe('RE-2026-1001');
    const invoice = await readInvoice(await finalize(t, t.sessions.owner, draft));
    expect(invoice.number).toBe('RE-2026-1001');
    // Without a date of its own the range still takes today.
    const next = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      numbering.next(ctx, 'invoice'),
    );
    expect(next.formatted).toBe('RE-2027-1002');
    t.bed.clock.set('2027-03-05T09:30:00.000Z');
  });

  it('R-RE-08: after a backdated invoice the next one is still measured against the latest date', async () => {
    const latest = await finalized('2027-03-04');
    // Backdated with a reason: finalized last, but not the latest date.
    await finalized('2027-02-01', 'Leistung im Februar, Rechnung nachgereicht');

    const draft = await readyDraft(t, t.sessions.owner, contactId, {
      invoiceDate: '2027-03-01',
      serviceDate: '2027-03-01',
    });
    expect((await check(draft)).findings).toContainEqual(
      expect.objectContaining({
        code: 'date_before_last_invoice',
        severity: 'confirm',
        detail: expect.objectContaining({
          lastInvoiceDate: '2027-03-04',
          lastInvoiceNumber: latest.number,
        }) as unknown,
      }),
    );
  });
});
