// What invoices put on the worklist "Zu erledigen" (PLT-05): overdue invoices (urgent after 30
// days) and drafts. Real PostgreSQL, invented data, the clock of the testbed (2027-03-05).
import { workItemSchema, type Invoice } from '@billjack/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '../../kernel/index.ts';
import * as invoices from './public.ts';
import {
  createContact,
  finalize,
  organization,
  readInvoice,
  readyDraft,
  setUpCompany,
  startInvoicesBed,
  type InvoicesBed,
  type TestContact,
} from './testing.ts';
import { draftInvoiceItems, overdueInvoiceItems } from './work-items.ts';

let t: InvoicesBed;
let holzwerk: TestContact;
let overdue: Invoice;

const inA = <T>(fn: (ctx: Ctx) => Promise<T>): Promise<T> =>
  t.bed.inWorkspace(t.bed.workspaces.a, fn);
const owner = () => t.sessions.owner;

beforeAll(async () => {
  t = await startInvoicesBed();
  await setUpCompany(t, t.bed.workspaces.a);
  holzwerk = await createContact(t, t.bed.workspaces.a, organization({ number: 'K-1001' }));
  overdue = await readInvoice(
    await finalize(
      t,
      owner(),
      await readyDraft(t, owner(), holzwerk.id, {
        invoiceDate: '2027-02-01',
        serviceDate: '2027-02-01',
        subject: 'Wartung Januar',
      }),
    ),
  );
  // Not overdue yet: due in 14 days.
  await readInvoice(await finalize(t, owner(), await readyDraft(t, owner(), holzwerk.id)));
  await readyDraft(t, owner(), holzwerk.id, { subject: 'Entwurf' });
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

describe('invoices.overdue', () => {
  it('PLT-05: lists an overdue invoice with its due date and a link to it – not the open one', async () => {
    const items = await inA((ctx) => overdueInvoiceItems.load(ctx));
    expect(items).toHaveLength(1);
    const [entry] = items;
    expect(workItemSchema.parse(entry)).toMatchObject({
      key: `invoices.overdue:${overdue.id}`,
      kind: 'invoice_overdue',
      severity: 'warning',
      title: `Rechnung ${overdue.number ?? ''} ist überfällig`,
      href: `/invoices/${overdue.id}`,
      dueDate: '2027-02-15',
    });
    // The due date is told once, in `dueDate` – not again in the text.
    expect(entry?.detail).toMatch(/offen$/);
  });

  it('PLT-05: is urgent 30 days after the due date', async () => {
    // 2027-03-17 is 30 days after 2027-02-15; one day earlier it is still a warning.
    t.bed.clock.set('2027-03-16T09:30:00.000Z');
    expect((await inA((ctx) => overdueInvoiceItems.load(ctx)))[0]?.severity).toBe('warning');
    t.bed.clock.set('2027-03-17T09:30:00.000Z');
    expect((await inA((ctx) => overdueInvoiceItems.load(ctx)))[0]?.severity).toBe('urgent');
    t.bed.clock.set('2027-03-05T09:30:00.000Z');
  });

  it('keeps the workspaces apart', async () => {
    const items = await t.bed.inWorkspace(t.bed.workspaces.b, (ctx) =>
      overdueInvoiceItems.load(ctx),
    );
    expect(items).toEqual([]);
  });
});

describe('invoices.drafts', () => {
  it('PLT-05: counts the drafts in one entry that leads to the list of drafts', async () => {
    const items = await inA((ctx) => draftInvoiceItems.load(ctx));
    expect(items).toEqual([
      {
        key: 'invoices.drafts',
        kind: 'invoice_drafts',
        severity: 'info',
        title: 'Ein Rechnungsentwurf wartet auf dich',
        href: '/invoices?tab=draft',
        count: 1,
      },
    ]);
  });
});

describe('receivablesOverview (public.ts)', () => {
  it('DSH-03: open and overdue counts and sums as the invoice list shows them', async () => {
    const overview = await inA((ctx) => invoices.receivablesOverview(ctx));
    // One overdue and one open invoice, each 3 × 85 € = 255 € gross (small business: no tax).
    expect(overview).toEqual({
      openCount: 2,
      openCents: 2 * 255_00,
      overdueCount: 1,
      overdueCents: 255_00,
      draftCount: 1,
    });
  });
});

describe('invoices.overdue with many invoices', () => {
  it('folds everything beyond 25 entries into one entry with a count', async () => {
    for (let index = 0; index < 26; index += 1) {
      await readInvoice(
        await finalize(
          t,
          owner(),
          await readyDraft(t, owner(), holzwerk.id, {
            invoiceDate: '2027-02-02',
            serviceDate: '2027-02-02',
            subject: `Wartung ${String(index)}`,
          }),
          { dateBeforeLastReason: 'Nachtrag' },
        ),
      );
    }
    const items = await inA((ctx) => overdueInvoiceItems.load(ctx));
    // 27 overdue invoices: 25 on their own, two folded.
    expect(items).toHaveLength(26);
    expect(items.at(-1)).toMatchObject({
      key: 'invoices.overdue:more',
      count: 2,
      href: '/invoices?tab=overdue',
    });
    expect(new Set(items.map((entry) => entry.key)).size).toBe(26);
  }, 120_000);
});
