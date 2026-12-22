// `/api/v1/activities` and the handlers that write them (PLT-06, CON-09): the
// timeline of an invoice shows finalizing, sending, payment and correction in the order they
// happened; a contact's timeline holds its documents', too; an activity is written once per event,
// never changed or deleted, and never shows another workspace. Invented data only.
import {
  activityListResponseSchema,
  allocationEvents,
  contactEvents,
  mailEvents,
  type Activity,
} from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recordActivity, type Ctx } from '../../kernel/index.ts';
import * as invoices from '../invoices/public.ts';
import * as receipts from '../receipts/public.ts';
import { activityHandlers } from './handlers.ts';
import {
  createCustomer,
  createLine,
  errorOf,
  finalizedInvoice,
  finalizedReceipt,
  readJson,
  setUpCompany,
  sqlStateOf,
  startSearchBed,
  type SearchBed,
} from './testing.ts';

let t: SearchBed;
let customer: string;
let customerB: string;
let invoiceId: string;
let invoiceNumber: string;
let stornoId: string;
let receiptId: string;

const A = () => t.bed.workspaces.a;
const B = () => t.bed.workspaces.b;
const day = (time: string) => `2027-03-01T${time}:00.000Z`;

async function timeline(
  entityType: 'contact' | 'invoice' | 'receipt',
  entityId: string,
  query = '',
  session = t.sessions.owner,
): Promise<{ items: Activity[]; total: number }> {
  const response = await t.call(
    'GET',
    `/activities?entityType=${entityType}&entityId=${entityId}${query}`,
    { session },
  );
  return activityListResponseSchema.parse(await readJson(response, 200));
}

const kindsOldestFirst = (items: Activity[]) => items.map((item) => item.kind).reverse();

/** What the allocation module raises for a payment of `cents` to a document. */
const allocated = (
  ctx: Ctx,
  transactionId: string,
  targetType: 'invoice' | 'receipt',
  targetId: string,
  cents: number,
) =>
  ctx.emit(
    allocationEvents.AllocationCreated,
    {
      allocationId: uuidv7(),
      transactionId,
      targetType,
      targetId,
      kind: 'payment',
      amountCents: cents,
      recognizedOn: '2027-03-03',
      source: 'manual',
      tenDayRule: false,
    },
    { entity: { type: 'allocation', id: targetId }, summary: 'Zuordnung' },
  );

beforeAll(async () => {
  t = await startSearchBed();
  await setUpCompany(t, A());
  await setUpCompany(t, B());

  t.at(day('08:00'));
  customer = await createCustomer(t, A(), 'Sonnenhof GmbH');
  customerB = await createCustomer(t, B(), 'Zeitgeist Verlag');

  // Invoice 1: finalized, sent, paid, then corrected in part – each step an hour later.
  t.at(day('09:00'));
  const invoice = await finalizedInvoice(t, customer, 25500);
  invoiceId = invoice.id;
  invoiceNumber = invoice.number ?? '';
  t.at(day('10:00'));
  await t.inA((ctx) =>
    ctx.emit(
      mailEvents.MailSent,
      {
        messageId: invoice.id,
        entityType: 'invoice',
        entityId: invoice.id,
        attempts: 1,
        archive: 'skipped',
      },
      { entity: { type: 'invoice', id: invoice.id }, summary: 'Rechnung versendet' },
    ),
  );
  t.at(day('11:00'));
  const line = await createLine(t, { amountCents: 25500, reference: invoiceNumber });
  await t.inA(async (ctx) => {
    await invoices.applyPayment(ctx, invoice.id, 25500);
    await allocated(ctx, line.id, 'invoice', invoice.id, 25500);
  });
  t.at(day('12:00'));
  await t.inA(async (ctx) => {
    const draft = await invoices.createCorrectionDraft(ctx, invoice.id);
    const saved = await invoices.updateCorrectionDraft(ctx, draft.id, draft.revision, {
      reason: 'Eine halbe Stunde zu viel berechnet',
      invoiceDate: draft.invoiceDate,
      subject: draft.subject,
      headerText: draft.headerText,
      footerText: draft.footerText,
      items: draft.items.map((item) => ({
        position: item.position,
        quantityMilli: 500,
        unitPriceCents: item.unitPriceCents,
      })),
    });
    await invoices.finalizeCorrection(ctx, t.deps, saved.id, saved.revision);
  });

  // Invoice 2: finalized and cancelled (Storno).
  t.at(day('13:00'));
  const second = await finalizedInvoice(t, customer, 11900);
  stornoId = second.id;
  t.at(day('14:00'));
  await t.inA((ctx) =>
    invoices.cancelInvoice(ctx, t.deps, { invoiceId: second.id, reason: 'Auftrag entfallen' }),
  );

  // A receipt, finalized and paid by a bank line.
  t.at(day('15:00'));
  const receipt = await finalizedReceipt(t, {
    number: 'ER-4711',
    counterpartyName: 'Papierhaus Nord GmbH',
    grossCents: 4990,
  });
  receiptId = receipt.id;
  t.at(day('16:00'));
  const outgoing = await createLine(t, {
    amountCents: -4990,
    counterpartyName: 'Papierhaus Nord GmbH',
  });
  await t.inA(async (ctx) => {
    await receipts.applyPayment(ctx, receipt.id, 4990);
    await allocated(ctx, outgoing.id, 'receipt', receipt.id, 4990);
  });
  await t.deliver();
}, 240_000);

afterAll(async () => {
  await t?.bed.close();
});

describe('the timeline of an invoice (PLT-06)', () => {
  it('shows finalizing, sending, payment and correction in the order they happened', async () => {
    const { items, total } = await timeline('invoice', invoiceId);
    const kinds = kindsOldestFirst(items);
    expect(total).toBe(items.length);
    const at = (kind: string) => kinds.indexOf(kind as Activity['kind']);
    expect(kinds[0]).toBe('document_finalized');
    expect(at('document_finalized')).toBeLessThan(at('document_sent'));
    expect(at('document_sent')).toBeLessThan(at('payment_allocated'));
    expect(at('payment_allocated')).toBeLessThan(at('document_corrected'));
    expect(at('document_paid')).toBeLessThan(at('document_corrected'));
    expect(kinds.at(-1)).toBe('document_corrected');
    // newest first, with the times of the events
    const times = items.map((item) => item.occurredAt);
    expect(times).toEqual([...times].sort().reverse());
    expect(items.find((item) => item.kind === 'document_finalized')?.occurredAt).toBe(
      '2027-03-01T09:00:00.000Z',
    );
  });

  it('carries ids, numbers and amounts – no names and no texts', async () => {
    const { items } = await timeline('invoice', invoiceId);
    const byKind = (kind: string) => items.find((item) => item.kind === kind);
    expect(byKind('document_finalized')?.ref).toEqual({
      documentKind: 'invoice',
      number: invoiceNumber,
      amountCents: 25500,
    });
    expect(byKind('payment_allocated')?.ref).toMatchObject({
      amountCents: 25500,
      allocationKind: 'payment',
      allocationSource: 'manual',
      number: invoiceNumber,
    });
    expect(byKind('document_corrected')?.ref).toMatchObject({
      correctionKind: 'partial',
      amountCents: 12750,
    });
    const text = JSON.stringify(items);
    expect(text).not.toMatch(/Sonnenhof|Tischlerei|Website-Pflege|Auftrag entfallen/);
  });

  it('knows who acted: the system for an automatic step, the person when one acted', async () => {
    const { items } = await timeline('invoice', invoiceId);
    const sent = items.find((item) => item.kind === 'document_sent');
    expect(sent?.actor).toEqual({ kind: 'job', label: 'test.direct' });

    // A person archives a contact: the event carries the user, the activity keeps it.
    const handler = activityHandlers.find(
      (entry) => entry.name === 'search.activity_contact_archived',
    );
    if (!handler) throw new Error('handler missing');
    const user = { kind: 'user' as const, id: t.bed.users.owner.id };
    await t.inA((ctx) =>
      handler.handle(ctx, {
        id: uuidv7(),
        type: 'contact.archived',
        version: 1,
        workspaceId: ctx.workspaceId,
        occurredAt: '2027-03-01T17:00:00.000Z',
        actor: user,
        entity: { type: 'contact', id: customer },
        payload: { contactId: customer },
      }),
    );
    const archived = (await timeline('contact', customer)).items.find(
      (item) => item.kind === 'contact_archived',
    );
    expect(archived?.actor).toEqual(user);
  });

  it('shows a cancellation once, as cancelled', async () => {
    const { items } = await timeline('invoice', stornoId);
    expect(kindsOldestFirst(items)).toEqual(['document_finalized', 'document_cancelled']);
    expect(items[0]?.ref).toMatchObject({ correctionKind: 'cancellation' });
  });

  it('hands out a page and the total', async () => {
    const page = await timeline('invoice', invoiceId, '&limit=2');
    expect(page.items).toHaveLength(2);
    expect(page.total).toBeGreaterThan(2);
    expect(page.items[0]?.kind).toBe('document_corrected');
  });
});

describe('the timeline of a contact (CON-09)', () => {
  it('holds its own activities and those of its documents, newest first', async () => {
    const { items } = await timeline('contact', customer);
    const kinds = kindsOldestFirst(items);
    expect(kinds[0]).toBe('contact_created');
    expect(kinds).toEqual(
      expect.arrayContaining([
        'document_finalized',
        'document_sent',
        'payment_allocated',
        'document_cancelled',
      ]),
    );
    // the corrections are invoice rows of this contact, too
    const entities = items.map((item) => item.entityId);
    expect(entities).toEqual(expect.arrayContaining([customer, invoiceId, stornoId]));
    expect(new Set(entities).size).toBe(5);
    expect(items.every((item) => item.contactId === null || item.contactId === customer)).toBe(
      true,
    );
  });

  it('notes which fields an update changed – the names only', async () => {
    await t.inA((ctx) =>
      ctx.emit(
        contactEvents.ContactUpdated,
        { contactId: customer, fields: ['displayName', 'billingEmail'] },
        { entity: { type: 'contact', id: customer }, summary: 'Kontakt geändert' },
      ),
    );
    await t.deliver();
    const { items } = await timeline('contact', customer);
    expect(items.find((item) => item.kind === 'contact_updated')?.ref).toEqual({
      fields: ['displayName', 'billingEmail'],
    });
  });
});

describe('the timeline of a receipt', () => {
  it('shows finalizing, payment and the receipt being paid', async () => {
    const { items } = await timeline('receipt', receiptId);
    const kinds = kindsOldestFirst(items);
    expect(kinds[0]).toBe('document_finalized');
    expect(kinds).toEqual(expect.arrayContaining(['payment_allocated', 'document_paid']));
  });
});

describe('one activity per event and record', () => {
  it('delivering the same events again writes nothing', async () => {
    const before = await timeline('invoice', invoiceId);
    expect(await t.deliver()).toBe(0);
    expect(await timeline('invoice', invoiceId)).toEqual(before);
  });

  it('a second call for the same event and record writes nothing', async () => {
    const written = await t.inA(async (ctx) => {
      const [row] = await ctx.db
        .select()
        .from(schema.activities)
        .where(eq(schema.activities.entityId, invoiceId))
        .limit(1);
      if (!row) throw new Error('no activity');
      return recordActivity(ctx, {
        entityType: row.entityType,
        entityId: row.entityId,
        contactId: row.contactId,
        kind: row.kind,
        occurredAt: row.occurredAt,
        actor: { kind: row.actorKind },
        sourceEventId: row.sourceEventId,
      });
    });
    expect(written).toBe(false);
  });

  it('refuses a reference with texts in it', async () => {
    await expect(
      t.inA((ctx) =>
        recordActivity(ctx, {
          entityType: 'invoice',
          entityId: invoiceId,
          contactId: null,
          kind: 'document_sent',
          occurredAt: new Date(),
          actor: { kind: 'job', label: 'test' },
          sourceEventId: invoiceId,
          ref: { note: 'Sonnenhof hat angerufen' } as never,
        }),
      ),
    ).rejects.toThrow();
  });
});

describe('what happened stays', () => {
  it('an activity cannot be changed or deleted – not even by the module', async () => {
    const changed = await t
      .inA((ctx) =>
        ctx.db
          .update(schema.activities)
          .set({ kind: 'document_paid' })
          .where(eq(schema.activities.entityId, invoiceId)),
      )
      .catch((error: unknown) => sqlStateOf(error));
    expect(changed).toBe('BJ001');
    const deleted = await t
      .inA((ctx) =>
        ctx.db.delete(schema.activities).where(eq(schema.activities.entityId, invoiceId)),
      )
      .catch((error: unknown) => sqlStateOf(error));
    expect(deleted).toBe('BJ001');
  });
});

describe('access, validation and workspaces', () => {
  it('needs a session; read access is enough', async () => {
    const path = `/activities?entityType=invoice&entityId=${invoiceId}`;
    expect((await t.call('GET', path)).status).toBe(401);
    expect((await t.call('GET', path, { session: t.sessions.readonly })).status).toBe(200);
  });

  it('refuses a missing or unknown kind, a bad id and a bad limit', async () => {
    for (const query of [
      '',
      `?entityId=${invoiceId}`,
      `?entityType=invoice`,
      `?entityType=banana&entityId=${invoiceId}`,
      `?entityType=invoice&entityId=not-an-id`,
      `?entityType=invoice&entityId=${invoiceId}&limit=0`,
      `?entityType=invoice&entityId=${invoiceId}&limit=201`,
    ]) {
      const response = await t.call('GET', `/activities${query}`, { session: t.sessions.owner });
      expect(response.status, query).toBe(400);
      expect((await errorOf(response)).code).toBe('VALIDATION_FAILED');
    }
  });

  it('an unknown record and a record of another workspace are 404, the same for both', async () => {
    const unknown = await t.call(
      'GET',
      '/activities?entityType=invoice&entityId=01939f6e-0000-7000-8000-0000000000aa',
      { session: t.sessions.owner },
    );
    expect(unknown.status).toBe(404);
    const foreign = await t.call('GET', `/activities?entityType=invoice&entityId=${invoiceId}`, {
      session: t.sessions.ownerB,
    });
    expect(foreign.status).toBe(404);
    expect((await errorOf(foreign)).code).toBe((await errorOf(unknown)).code);
    const foreignContact = await t.call(
      'GET',
      `/activities?entityType=contact&entityId=${customerB}`,
      {
        session: t.sessions.owner,
      },
    );
    expect(foreignContact.status).toBe(404);
  });

  it('shows B only its own activities', async () => {
    const mine = await timeline('contact', customerB, '', t.sessions.ownerB);
    expect(kindsOldestFirst(mine.items)).toEqual(['contact_created']);
    const rows = await t.inA((ctx) =>
      ctx.db.select({ workspaceId: schema.activities.workspaceId }).from(schema.activities),
    );
    expect(rows.every((row) => row.workspaceId === A().id)).toBe(true);
  });
});
