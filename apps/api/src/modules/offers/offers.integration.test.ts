// Offers through the routes: drafts, the check, finalizing with an own number
// range and a stored PDF, the customer's decision, a new version replacing the old one,
// "In Rechnung umwandeln" creating exactly one invoice draft, the list, and the roles.
import {
  offerCheckResponseSchema,
  offerEvents,
  offerListResponseSchema,
  offerSummarySchema,
  convertOfferResponseSchema,
  workItemSchema,
  type Offer,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getInvoice } from '../invoices/public.ts';
import { getOfferOfInvoice, listExpiringOffers } from './public.ts';
import { expiringOfferItems } from './work-items.ts';
import {
  contentOf,
  createContact,
  errorOf,
  finalize,
  item,
  readOffer,
  readyDraft,
  setUpCompany,
  startOffersBed,
  type OffersBed,
} from './testing.ts';

let t: OffersBed;
let contactId: string;
let contactB: string;

beforeAll(async () => {
  t = await startOffersBed();
  await setUpCompany(t, t.bed.workspaces.a);
  await setUpCompany(t, t.bed.workspaces.b);
  contactId = await createContact(t, t.bed.workspaces.a);
  contactB = await createContact(t, t.bed.workspaces.b);
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

const eventsOf = (type: string) =>
  t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
    ctx.db
      .select()
      .from(schema.outboxEvents)
      .where(
        and(
          eq(schema.outboxEvents.workspaceId, ctx.workspaceId),
          eq(schema.outboxEvents.type, type),
        ),
      ),
  );

const accepted = async (): Promise<Offer> => {
  const offer = await finalize(t, await readyDraft(t, contactId));
  return readOffer(await t.call('POST', `/${offer.id}/accept`, { session: t.sessions.owner }));
};

describe('drafts', () => {
  it('a new draft takes the recipient of the contact, today and 30 days of validity', async () => {
    const draft = await readOffer(
      await t.call('POST', '', { session: t.sessions.member, body: { contactId } }),
      201,
    );
    expect(draft).toMatchObject({
      status: 'draft',
      number: null,
      version: 1,
      offerDate: '2027-03-05',
      validUntil: '2027-04-04',
      recipient: {
        name: 'Tischlerei Holzwerk GmbH',
        addressLines: ['Werftstraße 8', '24143 Kiel'],
      },
      isExpired: false,
    });
    expect(draft.headerText).toContain('{{contact.greeting}}');
    const [created] = (await eventsOf(offerEvents.OfferDraftCreated.type)).filter(
      (row) => (row.payload as { offerId: string }).offerId === draft.id,
    );
    expect(created?.payload).toEqual({
      offerId: draft.id,
      contactId,
      source: 'blank',
      previousOfferId: null,
    });
  });

  it('saving calculates the amounts; an old revision is OFFER_DRAFT_STALE', async () => {
    const draft = await readyDraft(t, contactId);
    expect(draft.grossCents).toBe(102_000);
    expect(draft.items[0]).toMatchObject({ netCents: 102_000, taxCents: 0 });
    const stale = await t.call('PUT', `/${draft.id}`, {
      session: t.sessions.owner,
      body: { revision: draft.revision - 1, content: contentOf(draft) },
    });
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe('OFFER_DRAFT_STALE');
  });

  it('a contact of another workspace is a validation error, not a leak', async () => {
    const response = await t.call('POST', '', {
      session: t.sessions.owner,
      body: { contactId: contactB },
    });
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe('VALIDATION_FAILED');
  });

  it('invalid input is 400; without a session 401; read-only 403; foreign 404', async () => {
    const draft = await readyDraft(t, contactId);
    const invalid = await t.call('PUT', `/${draft.id}`, {
      session: t.sessions.owner,
      body: { revision: draft.revision, content: { ...contentOf(draft), items: 'x' } },
    });
    expect(invalid.status).toBe(400);
    expect((await t.call('GET', `/${draft.id}`)).status).toBe(401);
    expect((await t.call('GET', '')).status).toBe(401);
    const readonly = await t.call('POST', '', { session: t.sessions.readonly, body: {} });
    expect(readonly.status).toBe(403);
    expect(
      (
        await t.call('POST', `/${draft.id}/finalize`, {
          session: t.sessions.readonly,
          body: { revision: draft.revision },
        })
      ).status,
    ).toBe(403);
    expect((await t.call('GET', `/${draft.id}`, { session: t.sessions.readonly })).status).toBe(
      200,
    );
    expect((await t.call('GET', `/${draft.id}`, { session: t.sessions.ownerB })).status).toBe(404);
    expect((await t.call('DELETE', `/${draft.id}`, { session: t.sessions.ownerB })).status).toBe(
      404,
    );
  });

  it('a draft can be discarded; then it is gone', async () => {
    const draft = await readyDraft(t, contactId);
    expect((await t.call('DELETE', `/${draft.id}`, { session: t.sessions.owner })).status).toBe(
      204,
    );
    expect((await t.call('GET', `/${draft.id}`, { session: t.sessions.owner })).status).toBe(404);
  });

  it('the draft PDF is rendered fresh and not stored', async () => {
    const draft = await readyDraft(t, contactId);
    const response = await t.call('GET', `/${draft.id}/pdf`, { session: t.sessions.readonly });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    expect(t.renderer.inputs.at(-1)?.document.number).toBeNull();
  });
});

describe('check and finalize', () => {
  it('the check names what is missing; finalizing refuses with OFFER_INCOMPLETE', async () => {
    const draft = await readOffer(
      await t.call('POST', '', { session: t.sessions.owner, body: { contactId } }),
      201,
    );
    const broken = await readOffer(
      await t.call('PUT', `/${draft.id}`, {
        session: t.sessions.owner,
        body: {
          revision: draft.revision,
          content: { ...contentOf(draft), validUntil: '2027-03-01', headerText: '{{offer.foo}}' },
        },
      }),
    );
    const check = offerCheckResponseSchema.parse(
      await (await t.call('GET', `/${draft.id}/check`, { session: t.sessions.readonly })).json(),
    );
    expect(check.ready).toBe(false);
    expect(check.numberPreview).toBe('AN-1001');
    expect(check.findings.map((f) => f.code).sort()).toEqual(
      [
        'items_missing',
        'subject_missing',
        'unknown_placeholder',
        'valid_until_before_offer_date',
      ].sort(),
    );
    const refused = await t.call('POST', `/${draft.id}/finalize`, {
      session: t.sessions.owner,
      body: { revision: broken.revision },
    });
    expect(refused.status).toBe(422);
    const error = await errorOf(refused);
    expect(error.code).toBe('OFFER_INCOMPLETE');
    expect(error.details).toEqual({ findings: check.findings });
  });

  it('finalizing numbers from AN-1001, stores the PDF and freezes the offer', async () => {
    const offer = await finalize(t, await readyDraft(t, contactId));
    expect(offer).toMatchObject({ status: 'open', taxMode: 'small_business', grossCents: 102_000 });
    expect(offer.number).toMatch(/^AN-\d{4}$/);
    expect(offer.pdf?.mime).toBe('application/pdf');
    expect(offer.headerTextResolved).toContain('Guten Tag');
    expect(offer.headerTextResolved).not.toContain('{{');
    expect(t.renderer.inputs.at(-1)).toMatchObject({ validUntil: '2027-04-04' });
    expect(t.renderer.inputs.at(-1)?.document.number).toBe(offer.number);

    // Finalizing again answers with the same offer.
    const again = await finalize(t, offer);
    expect(again.number).toBe(offer.number);

    // Frozen: no saving, no discarding.
    const save = await t.call('PUT', `/${offer.id}`, {
      session: t.sessions.owner,
      body: { revision: offer.revision, content: contentOf(offer) },
    });
    expect(save.status).toBe(409);
    expect((await errorOf(save)).code).toBe('IMMUTABLE');
    expect((await t.call('DELETE', `/${offer.id}`, { session: t.sessions.owner })).status).toBe(
      409,
    );
    // The stored PDF is delivered, not rendered again.
    const rendered = t.renderer.inputs.length;
    const pdf = await t.call('GET', `/${offer.id}/pdf?download=1`, {
      session: t.sessions.readonly,
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-disposition')).toContain('attachment');
    expect(t.renderer.inputs.length).toBe(rendered);
  });

  it('a failing renderer is OFFER_PDF_FAILED and uses up no number', async () => {
    const draft = await readyDraft(t, contactId);
    const before = offerCheckResponseSchema.parse(
      await (await t.call('GET', `/${draft.id}/check`, { session: t.sessions.owner })).json(),
    ).numberPreview;
    t.renderer.fail = true;
    try {
      const response = await t.call('POST', `/${draft.id}/finalize`, {
        session: t.sessions.owner,
        body: { revision: draft.revision },
      });
      expect(response.status).toBe(502);
      const error = await errorOf(response);
      expect(error.code).toBe('OFFER_PDF_FAILED');
      expect(error.details).toBeUndefined();
    } finally {
      t.renderer.fail = false;
    }
    const after = offerCheckResponseSchema.parse(
      await (await t.call('GET', `/${draft.id}/check`, { session: t.sessions.owner })).json(),
    ).numberPreview;
    expect(after).toBe(before);
  });

  it('two finalizations at once give one number', async () => {
    const draft = await readyDraft(t, contactId);
    const [a, b] = await Promise.all([
      t.call('POST', `/${draft.id}/finalize`, {
        session: t.sessions.owner,
        body: { revision: draft.revision },
      }),
      t.call('POST', `/${draft.id}/finalize`, {
        session: t.sessions.owner,
        body: { revision: draft.revision },
      }),
    ]);
    const first = await readOffer(a);
    const second = await readOffer(b);
    expect(first.number).toBe(second.number);
  });

  it('the event carries IDs, dates and cents only', async () => {
    const offer = await finalize(t, await readyDraft(t, contactId));
    const [event] = (await eventsOf(offerEvents.OfferFinalized.type)).filter(
      (row) => (row.payload as { offerId: string }).offerId === offer.id,
    );
    expect(event?.payload).toEqual({
      offerId: offer.id,
      contactId,
      offerDate: '2027-03-05',
      validUntil: '2027-04-04',
      grossCents: 102_000,
      pdfFileId: offer.pdf?.id,
      supersededOfferId: null,
    });
  });
});

describe('decision, new version and conversion', () => {
  it('accept and reject only an open offer; the same call again is fine', async () => {
    const draft = await readyDraft(t, contactId);
    const notYet = await t.call('POST', `/${draft.id}/accept`, { session: t.sessions.owner });
    expect(notYet.status).toBe(409);
    const conflict = await errorOf(notYet);
    expect(conflict.code).toBe('OFFER_STATUS_CONFLICT');
    expect(conflict.details).toEqual({ status: 'draft' });
    const offer = await finalize(t, draft);
    const rejected = await readOffer(
      await t.call('POST', `/${offer.id}/reject`, { session: t.sessions.owner }),
    );
    expect(rejected.status).toBe('rejected');
    expect(rejected.decidedAt).not.toBeNull();
    const again = await readOffer(
      await t.call('POST', `/${offer.id}/reject`, { session: t.sessions.owner }),
    );
    expect(again.decidedAt).toBe(rejected.decidedAt);
    const accept = await t.call('POST', `/${offer.id}/accept`, { session: t.sessions.owner });
    expect(accept.status).toBe(409);
    expect(
      (await t.call('POST', `/${offer.id}/accept`, { session: t.sessions.readonly })).status,
    ).toBe(403);
  });

  it('a new version is a draft; finalized, it supersedes the old offer', async () => {
    const offer = await finalize(t, await readyDraft(t, contactId));
    const revised = await t.call('POST', `/${offer.id}/revise`, { session: t.sessions.owner });
    const draft = await readOffer(revised, 201);
    expect(draft).toMatchObject({
      status: 'draft',
      version: 2,
      previousOfferId: offer.id,
      grossCents: offer.grossCents,
    });
    // Asked again: the same draft.
    const same = await readOffer(
      await t.call('POST', `/${offer.id}/revise`, { session: t.sessions.owner }),
    );
    expect(same.id).toBe(draft.id);

    const changed = await readOffer(
      await t.call('PUT', `/${draft.id}`, {
        session: t.sessions.owner,
        body: {
          revision: draft.revision,
          content: { ...contentOf(draft), items: [item({ quantityMilli: 10_000 })] },
        },
      }),
    );
    const second = await finalize(t, changed);
    expect(second.grossCents).toBe(85_000);
    expect(second.number).not.toBe(offer.number);
    const old = await readOffer(await t.call('GET', `/${offer.id}`, { session: t.sessions.owner }));
    expect(old).toMatchObject({ status: 'superseded', supersededById: second.id });
    expect(old.grossCents).toBe(102_000);
    // A superseded offer cannot be accepted or revised.
    expect(
      (await t.call('POST', `/${offer.id}/accept`, { session: t.sessions.owner })).status,
    ).toBe(409);
    expect(
      (await t.call('POST', `/${offer.id}/revise`, { session: t.sessions.owner })).status,
    ).toBe(409);
  });

  it('a new version cannot replace an offer that was accepted meanwhile', async () => {
    const offer = await finalize(t, await readyDraft(t, contactId));
    const draft = await readOffer(
      await t.call('POST', `/${offer.id}/revise`, { session: t.sessions.owner }),
      201,
    );
    await readOffer(await t.call('POST', `/${offer.id}/accept`, { session: t.sessions.owner }));
    const refused = await t.call('POST', `/${draft.id}/finalize`, {
      session: t.sessions.owner,
      body: { revision: draft.revision },
    });
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).details).toEqual({ status: 'accepted' });
  });

  it('only an accepted offer can be converted', async () => {
    const offer = await finalize(t, await readyDraft(t, contactId));
    const refused = await t.call('POST', `/${offer.id}/convert`, { session: t.sessions.owner });
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).details).toEqual({ status: 'open' });
  });

  it('converting creates exactly one invoice draft – two clicks at once give the same', async () => {
    const offer = await accepted();
    const [a, b] = await Promise.all([
      t.call('POST', `/${offer.id}/convert`, { session: t.sessions.owner }),
      t.call('POST', `/${offer.id}/convert`, { session: t.sessions.owner }),
    ]);
    const first = convertOfferResponseSchema.parse(await a.json());
    const second = convertOfferResponseSchema.parse(await b.json());
    expect(first.invoiceId).toBe(second.invoiceId);
    expect([first.created, second.created].sort()).toEqual([false, true]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    const third = convertOfferResponseSchema.parse(
      await (await t.call('POST', `/${offer.id}/convert`, { session: t.sessions.owner })).json(),
    );
    expect(third).toMatchObject({ invoiceId: first.invoiceId, created: false });

    const invoices = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db.select().from(schema.invoices).where(eq(schema.invoices.id, first.invoiceId)),
    );
    expect(invoices).toHaveLength(1);
    const invoice = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      getInvoice(ctx, first.invoiceId),
    );
    expect(invoice).toMatchObject({
      status: 'draft',
      kind: 'invoice',
      contactId,
      subject: offer.subject,
      invoiceDate: '2027-03-05',
      paymentTermDays: 14,
      grossCents: offer.grossCents,
    });
    expect(invoice?.items.map((line) => line.name)).toEqual(offer.items.map((line) => line.name));
    expect(first.offer.invoiceId).toBe(first.invoiceId);
    const link = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      getOfferOfInvoice(ctx, first.invoiceId),
    );
    expect(link?.id).toBe(offer.id);
    const [event] = (await eventsOf(offerEvents.OfferConverted.type)).filter(
      (row) => (row.payload as { offerId: string }).offerId === offer.id,
    );
    expect(event?.payload).toEqual({ offerId: offer.id, invoiceId: first.invoiceId });
  });

  it('the link to the invoice stays while that invoice exists, and drops with a discarded draft', async () => {
    const offer = await accepted();
    const converted = convertOfferResponseSchema.parse(
      await (await t.call('POST', `/${offer.id}/convert`, { session: t.sessions.owner })).json(),
    );
    const inA = <T>(run: Parameters<typeof t.bed.inWorkspace<T>>[1]) =>
      t.bed.inWorkspace(t.bed.workspaces.a, run);
    // Emptying the link by hand would allow pointing the offer at another invoice in two steps.
    await expect(
      inA((ctx) =>
        ctx.db.update(schema.offers).set({ invoiceId: null }).where(eq(schema.offers.id, offer.id)),
      ),
    ).rejects.toThrow();
    // Discarding the draft removes the invoice, and the link with it.
    await inA(async (ctx) => {
      await ctx.db
        .delete(schema.invoiceItems)
        .where(eq(schema.invoiceItems.invoiceId, converted.invoiceId));
      await ctx.db.delete(schema.invoices).where(eq(schema.invoices.id, converted.invoiceId));
    });
    const [row] = await inA((ctx) =>
      ctx.db.select().from(schema.offers).where(eq(schema.offers.id, offer.id)),
    );
    expect(row?.invoiceId).toBeNull();
  });

  it('converting is a write: read-only 403, foreign 404', async () => {
    const offer = await accepted();
    expect(
      (await t.call('POST', `/${offer.id}/convert`, { session: t.sessions.readonly })).status,
    ).toBe(403);
    expect(
      (await t.call('POST', `/${offer.id}/convert`, { session: t.sessions.ownerB })).status,
    ).toBe(404);
  });
});

describe('list, tabs and the worklist', () => {
  it('expired is derived from the validity; the tabs count the same filter', async () => {
    const draft = await readyDraft(t, contactId);
    const short = await readOffer(
      await t.call('PUT', `/${draft.id}`, {
        session: t.sessions.owner,
        body: {
          revision: draft.revision,
          content: { ...contentOf(draft), subject: 'Kurzläufer Wartung', validUntil: '2027-03-08' },
        },
      }),
    );
    const offer = await finalize(t, short);
    const expiring = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => listExpiringOffers(ctx));
    expect(expiring.map((row) => row.id)).toContain(offer.id);
    // PLT-05: the worklist names the offer, its amount and its last valid day.
    const entries = await t.bed.inWorkspace(t.bed.workspaces.a, async (ctx) => [
      ...(await expiringOfferItems.load(ctx)),
    ]);
    const entry = entries.find((item) => item.key === `offers.expiring:${offer.id}`);
    expect(workItemSchema.parse(entry)).toMatchObject({
      kind: 'offer_expiring',
      href: `/offers/${offer.id}`,
      dueDate: '2027-03-08',
      title: `Angebot ${offer.number ?? ''} läuft bald ab`,
    });
    expect(entry?.detail).toContain('gültig bis 08.03.2027');
    const foreign = await t.bed.inWorkspace(t.bed.workspaces.b, async (ctx) => [
      ...(await expiringOfferItems.load(ctx)),
    ]);
    expect(foreign).toEqual([]);

    const list = offerListResponseSchema.parse(
      await (
        await t.call('GET', '?tab=open&q=Kurzläufer', { session: t.sessions.readonly })
      ).json(),
    );
    expect(list.items.map((row) => row.id)).toEqual([offer.id]);

    t.bed.clock.advance(4 * 24 * 60 * 60 * 1000);
    try {
      const expired = offerListResponseSchema.parse(
        await (
          await t.call('GET', '?tab=expired&q=Kurzläufer', { session: t.sessions.readonly })
        ).json(),
      );
      expect(expired.items).toHaveLength(1);
      expect(expired.items[0]).toMatchObject({ id: offer.id, status: 'open', isExpired: true });
      const summary = offerSummarySchema.parse(
        await (
          await t.call('GET', '/summary?q=Kurzläufer', { session: t.sessions.readonly })
        ).json(),
      );
      expect(summary.counts).toEqual({
        all: 1,
        draft: 0,
        open: 0,
        expired: 1,
        accepted: 0,
        rejected: 0,
        superseded: 0,
      });
      const after = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => listExpiringOffers(ctx));
      expect(after.map((row) => row.id)).not.toContain(offer.id);
    } finally {
      t.bed.clock.advance(-4 * 24 * 60 * 60 * 1000);
    }
  });

  it('pages with a cursor; another workspace sees nothing', async () => {
    const first = offerListResponseSchema.parse(
      await (await t.call('GET', '?limit=2', { session: t.sessions.owner })).json(),
    );
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toBeDefined();
    const second = offerListResponseSchema.parse(
      await (
        await t.call('GET', `?limit=2&cursor=${first.nextCursor ?? ''}`, {
          session: t.sessions.owner,
        })
      ).json(),
    );
    expect(second.items.map((row) => row.id)).not.toContain(first.items[0]?.id);
    const bad = await t.call('GET', '?cursor=abc', { session: t.sessions.owner });
    expect(bad.status).toBe(400);
    const foreign = offerListResponseSchema.parse(
      await (await t.call('GET', '', { session: t.sessions.ownerB })).json(),
    );
    expect(foreign.items).toEqual([]);
  });
});
