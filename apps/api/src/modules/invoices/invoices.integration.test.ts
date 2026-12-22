// Acceptance of invoices – invoices against a real PostgreSQL: drafts, the check and
// finalizing (R-RE-02/03/04/08, R-NUM-01/02, R-KU-03/07/08/10), immutability, access and
// isolation, events and audit entries. The 50 parallel finalizations live in
// `finalize-concurrency.integration.test.ts`.
import { createHash } from 'node:crypto';
import {
  DEFAULT_CONSUMER_DEFAULT_NOTICE,
  invoiceCheckResponseSchema,
  invoiceContactDefaultsSchema,
  invoiceEditorContextSchema,
  PLACE_OF_SUPPLY_NOTICES,
  type Invoice,
} from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { documentSnapshotOfInvoice } from '@billjack/domain';
import { and, asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listAuditEntries } from '../../kernel/audit/audit-log.ts';
import { files } from '../../kernel/index.ts';
import { getTextTemplate } from '../settings/public.ts';
import * as repo from './repo.ts';
import {
  addTaxStatus,
  COMPANY,
  contentOf,
  createContact,
  errorOf,
  finalize,
  item,
  organization,
  person,
  readInvoice,
  readyDraft,
  renameOrganization,
  setCompany,
  setUpCompany,
  startInvoicesBed,
  type InvoicesBed,
  type TestContact,
} from './testing.ts';

let t: InvoicesBed;
let holzwerk: TestContact;
let madsen: TestContact;
let nordlys: TestContact;

const owner = () => t.sessions.owner;

beforeAll(async () => {
  t = await startInvoicesBed();
  const a = t.bed.workspaces.a;
  await setUpCompany(t, a);
  holzwerk = await createContact(t, a, organization({ number: 'K-1001' }));
  madsen = await createContact(
    t,
    a,
    person({ number: 'K-1002', parentOrganizationId: holzwerk.id }),
  );
  nordlys = await createContact(
    t,
    a,
    organization({
      number: 'K-1003',
      organizationName: 'Nordlys Arkitekter ApS',
      vatId: 'DK12345678',
      address: { street: 'Vesterbrogade 10', zip: '1620', city: 'København V', country: 'DK' },
      billingEmail: null,
    }),
  );
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

const check = async (invoice: Invoice, session = owner()) => {
  const response = await t.call('GET', `/${invoice.id}/check`, { session });
  expect(response.status).toBe(200);
  return invoiceCheckResponseSchema.parse(await response.json());
};

const eventsOf = async (invoiceId: string, type?: string) =>
  t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
    ctx.db
      .select()
      .from(schema.outboxEvents)
      .where(
        and(
          eq(schema.outboxEvents.entityId, invoiceId),
          type ? eq(schema.outboxEvents.type, type) : undefined,
        ),
      )
      .orderBy(asc(schema.outboxEvents.occurredAt)),
  );

const auditOf = async (invoiceId: string) => {
  await t.bed.settle();
  const page = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
    listAuditEntries(ctx, { entityType: 'invoice', entityId: invoiceId }),
  );
  return page.items;
};

/** The SQLSTATE of a database error, wrapped by the ORM or not. */
function sqlStateOf(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    if ('code' in current && typeof current.code === 'string') return current.code;
    current = current.cause;
  }
  return undefined;
}

const rowOf = (id: string) => t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => repo.findRow(ctx, id));

// ── access ──────────────────────────────────────────────────────────────────────────────────

describe('access and isolation', () => {
  let draft: Invoice;
  beforeAll(async () => {
    draft = await readyDraft(t, owner(), holzwerk.id);
  });

  const routes = (id: string): [string, string, unknown][] => [
    ['GET', '', undefined],
    ['GET', '/summary', undefined],
    ['GET', '/export', undefined],
    ['GET', `/contact-defaults?contactId=${holzwerk.id}`, undefined],
    ['GET', '/editor-context', undefined],
    ['POST', '', {}],
    ['GET', `/${id}`, undefined],
    ['PUT', `/${id}`, { revision: 1, content: contentOf(draft) }],
    ['DELETE', `/${id}`, undefined],
    ['GET', `/${id}/check`, undefined],
    ['POST', `/${id}/finalize`, { revision: 1 }],
    ['POST', `/${id}/duplicate`, undefined],
    ['GET', `/${id}/pdf`, undefined],
  ];

  it('answers 401 without a session on every route', async () => {
    for (const [method, path, body] of routes(draft.id)) {
      const response = await t.call(method, path, { session: null, body });
      expect(response.status, `${method} ${path}`).toBe(401);
    }
  });

  it('lets readonly read and refuses every change with 403', async () => {
    for (const [method, path, body] of routes(draft.id)) {
      const response = await t.call(method, path, { session: t.sessions.readonly, body });
      expect(response.status, `${method} ${path}`).toBe(method === 'GET' ? 200 : 403);
    }
    expect((await rowOf(draft.id))?.revision).toBe(draft.revision);
  });

  it('answers 404 for an invoice of another workspace – on every route', async () => {
    for (const [method, path, body] of routes(draft.id).filter(([, path]) =>
      path.includes(draft.id),
    )) {
      const response = await t.call(method, path, { session: t.sessions.ownerB, body });
      expect(response.status, `${method} ${path}`).toBe(404);
    }
    const contactDefaults = await t.call('GET', `/contact-defaults?contactId=${holzwerk.id}`, {
      session: t.sessions.ownerB,
    });
    expect(contactDefaults.status).toBe(404);
    const list = await t.call('GET', '?tab=all', { session: t.sessions.ownerB });
    expect(((await list.json()) as { items: unknown[] }).items).toEqual([]);
    expect(await rowOf(draft.id)).not.toBeNull();
  });

  it('answers 404 for an unknown ID and 400 for a malformed one', async () => {
    expect((await t.call('GET', `/${uuidv7()}`, { session: owner() })).status).toBe(404);
    expect((await t.call('GET', '/keine-id', { session: owner() })).status).toBe(400);
  });
});

// ── drafts ──────────────────────────────────────────────────────────────────────────────────

describe('drafts', () => {
  it('R-RE-01: a new draft takes today, the payment term, the default texts and the contact', async () => {
    const response = await t.call('POST', '', {
      session: t.sessions.member,
      body: { contactId: madsen.id },
    });
    const draft = await readInvoice(response, 201);
    expect(draft).toMatchObject({
      kind: 'invoice',
      status: 'draft',
      number: null,
      revision: 1,
      contactId: madsen.id,
      placeOfSupply: 'DE',
      taxableDomestic: true,
      invoiceDate: '2027-03-05',
      paymentTermDays: 14,
      dueDate: '2027-03-19',
      items: [],
      grossCents: 0,
      openCents: 0,
      issuer: null,
      pdf: null,
      headerTextResolved: null,
    });
    expect(draft.recipient).toEqual({
      name: 'Tischlerei Holzwerk GmbH',
      contactPerson: 'Henrik Madsen',
      addressLines: ['Werftstraße 8', '24143 Kiel'],
      country: 'DE',
      vatId: null,
      number: madsen.number,
    });
    const [header, footer] = await t.bed.inWorkspace(t.bed.workspaces.a, async (ctx) => [
      await getTextTemplate(ctx, 'invoice_header'),
      await getTextTemplate(ctx, 'invoice_footer'),
    ]);
    expect(draft.headerText).toBe(header?.body);
    expect(draft.footerText).toBe(footer?.body);
    expect(draft.footerText).not.toBeNull();

    const events = await eventsOf(draft.id, 'invoice.draft_created');
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toEqual({
      invoiceId: draft.id,
      kind: 'invoice',
      contactId: madsen.id,
      source: 'blank',
    });
    expect((await auditOf(draft.id)).map((entry) => entry.action)).toEqual([
      'invoice.draft_created',
    ]);
  });

  it('a draft without contact has no recipient; an unknown contact is refused', async () => {
    const blank = await readInvoice(await t.call('POST', '', { session: owner(), body: {} }), 201);
    expect(blank.recipient).toBeNull();
    const foreign = await t.call('POST', '', {
      session: owner(),
      body: { contactId: uuidv7() },
    });
    expect(foreign.status).toBe(400);
  });

  it('R-GELD-02/03: saving recalculates amounts and due date, counts the revision up, raises no event', async () => {
    const draft = await readInvoice(
      await t.call('POST', '', { session: owner(), body: { contactId: holzwerk.id } }),
      201,
    );
    const saved = await readInvoice(
      await t.call('PUT', `/${draft.id}`, {
        session: owner(),
        body: {
          revision: 1,
          content: {
            ...contentOf(draft),
            paymentTermDays: 30,
            items: [
              item({ quantityMilli: 3000, unitPriceCents: 3333 }),
              item({ quantityMilli: 1500, unitPriceCents: 8500 }),
              item({ quantityMilli: 333, unitPriceCents: 10000 }),
              item({
                quantityMilli: 1000,
                unitPriceCents: 19999,
                discount: { type: 'percent', basisPoints: 750 },
              }),
            ],
            totalDiscount: { type: 'amount', cents: 100 },
          },
        },
      }),
    );
    expect(saved.revision).toBe(2);
    expect(saved.items.map((line) => line.grossCents)).toEqual([9999, 12750, 3330, 18499]);
    expect(saved.items[3]).toMatchObject({ discountCents: 1500, taxCode: 'KU19', taxRateBp: 0 });
    expect(saved.items.map((line) => line.position)).toEqual([1, 2, 3, 4]);
    expect(saved).toMatchObject({
      subtotalCents: 44578,
      totalDiscountCents: 100,
      netCents: 44478,
      taxCents: 0,
      grossCents: 44478,
      openCents: 0,
      dueDate: '2027-04-04',
    });
    expect(await eventsOf(draft.id)).toHaveLength(1); // only draft_created

    const stale = await t.call('PUT', `/${draft.id}`, {
      session: owner(),
      body: { revision: 1, content: contentOf(saved) },
    });
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe('INVOICE_DRAFT_STALE');
  });

  it('refuses invalid content with field paths and unknown references', async () => {
    const draft = await readInvoice(await t.call('POST', '', { session: owner(), body: {} }), 201);
    const invalid = await t.call('PUT', `/${draft.id}`, {
      session: owner(),
      body: {
        revision: 1,
        content: { ...contentOf(draft), items: [item({ quantityMilli: 1.5 })] },
      },
    });
    expect(invalid.status).toBe(400);
    expect(JSON.stringify(await errorOf(invalid))).toContain('content.items.0.quantityMilli');
    const product = await t.call('PUT', `/${draft.id}`, {
      session: owner(),
      body: {
        revision: 1,
        content: { ...contentOf(draft), items: [item({ productId: uuidv7() })] },
      },
    });
    expect(product.status).toBe(400);
    expect(JSON.stringify(await errorOf(product))).toContain('content.items.0.productId');
    expect((await rowOf(draft.id))?.revision).toBe(1);
  });

  it('R-RE-01: a draft can be discarded', async () => {
    const draft = await readyDraft(t, owner(), holzwerk.id);
    const response = await t.call('DELETE', `/${draft.id}`, { session: owner() });
    expect(response.status).toBe(204);
    expect((await t.call('GET', `/${draft.id}`, { session: owner() })).status).toBe(404);
    const events = await eventsOf(draft.id, 'invoice.draft_discarded');
    expect(events.map((event) => event.payload)).toEqual([
      { invoiceId: draft.id, kind: 'invoice' },
    ]);
  });
});

// ── editor helpers ──────────────────────────────────────────────────────────────────────────

describe('editor helpers', () => {
  it('contact defaults: recipient copy, payment term, greeting, e-mail, place of supply', async () => {
    const response = await t.call('GET', `/contact-defaults?contactId=${madsen.id}`, {
      session: t.sessions.readonly,
    });
    expect(response.status).toBe(200);
    expect(invoiceContactDefaultsSchema.parse(await response.json())).toEqual({
      recipient: {
        name: 'Tischlerei Holzwerk GmbH',
        contactPerson: 'Henrik Madsen',
        addressLines: ['Werftstraße 8', '24143 Kiel'],
        country: 'DE',
        vatId: null,
        number: madsen.number,
      },
      paymentTermDays: 14,
      placeOfSupply: 'DE',
      greeting: 'Guten Tag Herr Madsen',
      email: 'buchhaltung@holzwerk.example',
      // R-MAHN-01: a business customer gets no notice on default.
      consumerNotice: { text: DEFAULT_CONSUMER_DEFAULT_NOTICE, applies: false },
    });
    const abroad = invoiceContactDefaultsSchema.parse(
      await (
        await t.call('GET', `/contact-defaults?contactId=${nordlys.id}`, {
          session: owner(),
        })
      ).json(),
    );
    expect(abroad).toMatchObject({ placeOfSupply: 'EU_B2B', email: null, greeting: 'Guten Tag' });
    expect(abroad.recipient.vatId).toBe('DK12345678');
    expect(
      (
        await t.call('GET', `/contact-defaults?contactId=${uuidv7()}`, {
          session: owner(),
        })
      ).status,
    ).toBe(404);
    expect(
      (await t.call('GET', '/contact-defaults?contactId=x', { session: owner() })).status,
    ).toBe(400);
  });

  it('editor context: sender of today, letterhead, tax status, next number', async () => {
    const response = await t.call('GET', '/editor-context', { session: owner() });
    const context = invoiceEditorContextSchema.parse(await response.json());
    expect(context).toMatchObject({
      taxMode: 'small_business',
      companyMissing: [],
      defaultPaymentTermDays: 14,
      issuer: {
        name: COMPANY.name,
        addressLines: ['Musterweg 12', '24103 Kiel'],
        taxNumber: COMPANY.taxNumber,
        smallBusinessNotice: expect.stringContaining('§ 19') as unknown,
      },
    });
    expect(context.numberPreview).not.toBe('');
  });

  it('editor context of an empty workspace: empty sender, everything missing – never an error', async () => {
    const response = await t.call('GET', '/editor-context', {
      session: t.sessions.ownerB,
    });
    expect(response.status).toBe(200);
    const context = invoiceEditorContextSchema.parse(await response.json());
    expect(context).toMatchObject({
      taxMode: null,
      companyMissing: ['name', 'address', 'tax_id', 'tax_status'],
      issuer: { name: '', addressLines: [], smallBusinessNotice: null },
    });
  });
});

// ── check and finalize ──────────────────────────────────────────────────────────────────────

describe('finalize', () => {
  it('R-RE-03: number, snapshots, resolved texts, PDF and hash – and a repeat changes nothing', async () => {
    const draft = await readyDraft(t, t.sessions.member, madsen.id, {
      headerText: '{{contact.greeting}},\nhier die Rechnung {{document.number}}.',
      footerText: 'Zahlbar bis {{invoice.due_date}}.',
    });
    const before = await check(draft);
    expect(before.ready).toBe(true);
    expect(before.billingEmail).toBe('buchhaltung@holzwerk.example');

    const key = { 'Idempotency-Key': `finalize-${draft.id}` };
    const response = await finalize(t, t.sessions.member, draft, undefined, key);
    const invoice = await readInvoice(response);
    expect(invoice).toMatchObject({
      status: 'open',
      number: before.numberPreview,
      revision: draft.revision,
      openCents: 25500,
      grossCents: 25500,
      taxMode: 'small_business',
      headerTextResolved: `Guten Tag Herr Madsen,\nhier die Rechnung ${before.numberPreview}.`,
      footerTextResolved: 'Zahlbar bis 19.03.2027.',
      headerText: '{{contact.greeting}},\nhier die Rechnung {{document.number}}.',
    });
    expect(invoice.issuer).toMatchObject({
      name: COMPANY.name,
      taxNumber: COMPANY.taxNumber,
      taxStatus: { regime: 'small_business', incomeType: 'freelance' },
    });
    expect(invoice.recipient?.name).toBe('Tischlerei Holzwerk GmbH');
    expect(invoice.finalizedAt).not.toBeNull();
    expect(invoice.pdf?.mime).toBe('application/pdf');

    const row = await rowOf(draft.id);
    expect(row).toMatchObject({ retainUntil: '2035-12-31', pdfFileId: invoice.pdf?.id });
    const stored = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      files.read(ctx, invoice.pdf?.id ?? ''),
    );
    const hash = createHash('sha256').update(stored.bytes).digest('hex');
    expect(row?.pdfSha256).toBe(hash);
    expect(invoice.pdf?.sha256).toBe(hash);
    expect(row?.searchText).toContain(invoice.number?.toLowerCase());

    // The renderer got the finished document.
    const document = t.renderer.documents.at(-1);
    expect(document).toMatchObject({
      number: invoice.number,
      notices: [expect.stringContaining('§ 19') as unknown],
      taxMode: 'small_business',
    });

    // Same key → the stored answer; another call → the invoice unchanged, no second number.
    const replay = await finalize(t, t.sessions.member, draft, undefined, key);
    expect(replay.headers.get('Idempotent-Replayed')).toBe('true');
    expect(await readInvoice(replay)).toEqual(invoice);
    const again = await readInvoice(await finalize(t, t.sessions.member, draft));
    expect(again).toEqual(invoice);
    expect((await check(await readyDraft(t, owner(), holzwerk.id))).numberPreview).not.toBe(
      invoice.number,
    );

    expect((await eventsOf(draft.id, 'invoice.finalized')).map((e) => e.payload)).toEqual([
      {
        invoiceId: draft.id,
        kind: 'invoice',
        number: invoice.number,
        contactId: madsen.id,
        invoiceDate: '2027-03-05',
        dueDate: '2027-03-19',
        grossCents: 25500,
        taxableDomestic: true,
        pdfFileId: invoice.pdf?.id,
      },
    ]);
    const audit = await auditOf(draft.id);
    const finalized = audit.find((entry) => entry.action === 'invoice.finalized');
    expect(finalized?.summary).toBe(`Rechnung ${invoice.number ?? ''} festgeschrieben`);
    // No whole documents in the audit log.
    expect(JSON.stringify(audit)).not.toContain('Werftstraße');
    expect(JSON.stringify(audit)).not.toContain('Zahlbar bis');
  });

  it('R-NUM-02: a failing PDF finalizes nothing and uses no number', async () => {
    const draft = await readyDraft(t, owner(), holzwerk.id);
    const { numberPreview } = await check(draft);
    t.renderer.fail = true;
    let failed: Response;
    try {
      failed = await finalize(t, owner(), draft);
    } finally {
      t.renderer.fail = false;
    }
    expect(failed.status).toBe(502);
    expect((await errorOf(failed)).code).toBe('INVOICE_PDF_FAILED');
    expect(await rowOf(draft.id)).toMatchObject({
      status: 'draft',
      number: null,
      finalizedAt: null,
    });
    expect(await eventsOf(draft.id, 'invoice.finalized')).toEqual([]);

    const next = await readyDraft(t, owner(), holzwerk.id);
    const finalized = await readInvoice(await finalize(t, owner(), next));
    expect(finalized.number).toBe(numberPreview);
    // The draft can be finalized later and gets the next number.
    const retried = await readInvoice(await finalize(t, owner(), draft));
    expect(retried.status).toBe('open');
    expect(retried.number).not.toBe(numberPreview);
  });

  it('R-RE-03: a stale revision is refused', async () => {
    const draft = await readyDraft(t, owner(), holzwerk.id);
    const response = await t.call('POST', `/${draft.id}/finalize`, {
      session: owner(),
      body: { revision: draft.revision - 1 },
    });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe('INVOICE_DRAFT_STALE');
  });

  it('R-RE-04: a finalized invoice refuses changes – in the service and in the database', async () => {
    const draft = await readyDraft(t, owner(), holzwerk.id);
    const invoice = await readInvoice(await finalize(t, owner(), draft));

    const put = await t.call('PUT', `/${invoice.id}`, {
      session: owner(),
      body: { revision: invoice.revision, content: { ...contentOf(invoice), subject: 'Neu' } },
    });
    expect(put.status).toBe(409);
    expect((await errorOf(put)).code).toBe('IMMUTABLE');
    const remove = await t.call('DELETE', `/${invoice.id}`, { session: owner() });
    expect(remove.status).toBe(409);
    expect((await errorOf(remove)).code).toBe('IMMUTABLE');
    const checked = await t.call('GET', `/${invoice.id}/check`, { session: owner() });
    expect(checked.status).toBe(409);

    const direct = await t.bed
      .inWorkspace(t.bed.workspaces.a, (ctx) =>
        ctx.db
          .update(schema.invoiceItems)
          .set({ name: 'Geändert' })
          .where(eq(schema.invoiceItems.invoiceId, invoice.id)),
      )
      .then(() => null, sqlStateOf);
    expect(direct).toBe('BJ001');

    // Later changes of company and contact never reach the document.
    const a = t.bed.workspaces.a;
    await setCompany(t, a, { name: 'Nordlicht Studio Neu' });
    await renameOrganization(t, a, holzwerk.id, 'Holzwerk Neu GmbH');
    try {
      const after = await readInvoice(await t.call('GET', `/${invoice.id}`, { session: owner() }));
      expect(after).toEqual(invoice);
      expect(after.issuer?.name).toBe(COMPANY.name);
      expect(after.recipient?.name).toBe('Tischlerei Holzwerk GmbH');
    } finally {
      await setCompany(t, a);
      await renameOrganization(t, a, holzwerk.id, 'Tischlerei Holzwerk GmbH');
    }
  });

  it.each([
    ['contact', { contactId: null }, 'contact_missing'],
    ['recipient name', 'recipient.name', 'recipient_name_missing'],
    ['recipient address', 'recipient.addressLines', 'recipient_address_missing'],
    ['invoice date', { invoiceDate: null }, 'invoice_date_missing'],
    ['service date', { serviceDate: null }, 'service_date_missing'],
    ['payment term', { paymentTermDays: null }, 'payment_term_missing'],
    ['subject', { subject: null }, 'subject_missing'],
    ['items', { items: [] }, 'items_missing'],
    ['item name', { items: [item({ name: '' })] }, 'item_name_missing'],
  ] as const)('R-RE-02: without %s → finding and 422', async (_name, change, code) => {
    const base = await readyDraft(t, owner(), holzwerk.id);
    const content = contentOf(base);
    const changed =
      change === 'recipient.name'
        ? { recipient: { ...content.recipient!, name: '' } }
        : change === 'recipient.addressLines'
          ? { recipient: { ...content.recipient!, addressLines: [] } }
          : change;
    const draft = await readInvoice(
      await t.call('PUT', `/${base.id}`, {
        session: owner(),
        body: { revision: base.revision, content: { ...content, ...changed } },
      }),
    );
    const result = await check(draft);
    expect(result.ready).toBe(false);
    expect(result.findings.map((finding) => finding.code)).toContain(code);
    const response = await finalize(t, owner(), draft);
    expect(response.status).toBe(422);
    const error = await errorOf(response);
    expect(error.code).toBe('INVOICE_INCOMPLETE');
    expect(JSON.stringify(error.details)).toContain(code);
    expect((await rowOf(draft.id))?.number).toBeNull();
  });

  it('R-RE-02: without tax number and VAT ID of the company → company_incomplete', async () => {
    const draft = await readyDraft(t, owner(), holzwerk.id);
    await setCompany(t, t.bed.workspaces.a, { taxNumber: null });
    try {
      const result = await check(draft);
      expect(result.findings).toContainEqual({
        code: 'company_incomplete',
        severity: 'blocker',
        path: null,
        detail: { missing: ['tax_id'] },
      });
      expect((await finalize(t, owner(), draft)).status).toBe(422);
    } finally {
      await setCompany(t, t.bed.workspaces.a);
    }
  });

  it('R-KU-08: "zzgl. 19 % MwSt." in the footer blocks, the § 19 notice does not', async () => {
    const taxed = await readyDraft(t, owner(), holzwerk.id, {
      footerText: 'Alle Preise zzgl. 19 % MwSt.',
    });
    expect((await check(taxed)).findings).toEqual([
      {
        code: 'tax_statement_in_text',
        severity: 'blocker',
        path: 'footerText',
        detail: { excerpt: 'zzgl. 19 % MwSt.' },
      },
    ]);
    expect((await finalize(t, owner(), taxed)).status).toBe(422);

    const notice = await readyDraft(t, owner(), holzwerk.id, {
      footerText: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
    });
    expect((await check(notice)).ready).toBe(true);
  });

  it('R-RE-08: a date before the last invoice needs a reason, which goes to the audit log', async () => {
    const draft = await readyDraft(t, owner(), holzwerk.id, {
      invoiceDate: '2027-03-01',
      serviceDate: '2027-03-01',
    });
    const result = await check(draft);
    expect(result.ready).toBe(true);
    expect(result.findings).toContainEqual(
      expect.objectContaining({ code: 'date_before_last_invoice', severity: 'confirm' }),
    );
    const refused = await finalize(t, owner(), draft);
    expect(refused.status).toBe(422);
    expect((await errorOf(refused)).code).toBe('INVOICE_ACKNOWLEDGEMENT_REQUIRED');

    const reason = 'Leistung wurde am 01.03. abgerechnet, Rechnung nachgereicht';
    const invoice = await readInvoice(
      await finalize(t, owner(), draft, { dateBeforeLastReason: reason }),
    );
    expect(invoice.status).toBe('open');
    const entry = (await auditOf(invoice.id)).find((e) => e.action === 'invoice.finalized');
    expect(entry?.diff).toEqual({ dateBeforeLastReason: { from: null, to: reason } });
  });

  it('R-KU-10: an invoice to an EU business carries the notice and the VAT ID and does not count', async () => {
    const domestic = await readyDraft(t, owner(), holzwerk.id);
    const before = (await check(domestic)).threshold;

    const contactDefaults = invoiceContactDefaultsSchema.parse(
      await (
        await t.call('GET', `/contact-defaults?contactId=${nordlys.id}`, {
          session: owner(),
        })
      ).json(),
    );
    const draft = await readyDraft(t, owner(), nordlys.id, {
      recipient: contactDefaults.recipient,
      placeOfSupply: 'EU_B2B',
      items: [item({ quantityMilli: 1000, unitPriceCents: 68000 })],
    });
    const result = await check(draft);
    expect(result.threshold).toBeNull();
    expect(result.findings.map((finding) => finding.code)).toEqual(['billing_email_missing']);

    const invoice = await readInvoice(await finalize(t, owner(), draft));
    expect(invoice).toMatchObject({ placeOfSupply: 'EU_B2B', taxableDomestic: false });
    const document = t.renderer.documents.at(-1);
    expect(document?.notices).toEqual([
      expect.stringContaining('§ 19') as unknown,
      PLACE_OF_SUPPLY_NOTICES.EU_B2B,
    ]);
    expect(document?.recipient).toMatchObject({ vatId: 'DK12345678', country: 'DK' });
    expect((await check(domestic)).threshold).toEqual(before);
  });

  it('R-KU-07: passing the limit needs a confirmation, which goes to the audit log', async () => {
    // 97.000 € take the year close to the limit: information only.
    const big = await readyDraft(t, owner(), holzwerk.id, {
      items: [item({ quantityMilli: 1000, unitPriceCents: 97_000_00 })],
    });
    const near = await check(big);
    expect(near.threshold).toMatchObject({ year: 2027, limitCents: 100_000_00, level: 'near_95' });
    expect(near.findings).toContainEqual(
      expect.objectContaining({ code: 'threshold_near', severity: 'info' }),
    );
    await readInvoice(await finalize(t, owner(), big));

    const over = await readyDraft(t, owner(), holzwerk.id, {
      items: [item({ quantityMilli: 1000, unitPriceCents: 2_000_00 })],
    });
    const exceeded = await check(over);
    expect(exceeded.threshold?.level).toBe('exceeded');
    expect(exceeded.ready).toBe(true);
    const refused = await finalize(t, owner(), over);
    expect(refused.status).toBe(422);
    const error = await errorOf(refused);
    expect(error.code).toBe('INVOICE_ACKNOWLEDGEMENT_REQUIRED');
    expect(JSON.stringify(error.details)).toContain('threshold_exceeded');

    const invoice = await readInvoice(
      await finalize(t, owner(), over, { thresholdExceeded: true }),
    );
    expect(invoice.status).toBe('open');
    const entry = (await auditOf(invoice.id)).find((e) => e.action === 'invoice.finalized');
    expect(entry?.diff).toEqual({ acknowledgedThresholdExceeded: { from: null, to: true } });
  });
});

// ── tax status on the service date, founding year (workspace B) ────────────────────────────

describe('tax status of workspace B', () => {
  let customer: TestContact;
  let foundingPeriodId: string;
  const ownerB = () => t.sessions.ownerB;

  beforeAll(async () => {
    const b = t.bed.workspaces.b;
    await setUpCompany(t, b, { isFoundingYear: true, name: 'Petersen Ferienwohnung' });
    foundingPeriodId = await addTaxStatus(t, b, {
      validFrom: '2027-06-15',
      isFoundingYear: true,
      incomeType: 'trade',
    });
    await addTaxStatus(t, b, { validFrom: '2028-01-01', regime: 'standard', incomeType: 'trade' });
    customer = await createContact(t, b, organization({ organizationName: 'Gästehaus Möwe' }));
  });

  it('R-KU-03: the tax status at the end of the service period is copied', async () => {
    const draft = await readyDraft(t, ownerB(), customer.id, {
      serviceDate: null,
      servicePeriodStart: '2027-06-01',
      servicePeriodEnd: '2027-06-30',
    });
    const invoice = await readInvoice(await finalize(t, ownerB(), draft));
    expect(invoice.taxMode).toBe('small_business');
    expect(invoice.issuer?.taxStatus).toEqual({
      periodId: foundingPeriodId,
      regime: 'small_business',
      incomeType: 'trade',
    });
  });

  it('R-KU-03: a period ending under standard taxation cannot be finalized yet', async () => {
    const draft = await readyDraft(t, ownerB(), customer.id, {
      serviceDate: null,
      servicePeriodStart: '2027-12-15',
      servicePeriodEnd: '2028-01-15',
    });
    const result = await check(draft, ownerB());
    expect(result.findings.map((finding) => finding.code)).toContain('tax_regime_not_supported');
    expect(result.threshold).toBeNull();
    expect((await finalize(t, ownerB(), draft)).status).toBe(422);
  });

  it('R-KU-04: the founding year counts against 25.000 €', async () => {
    const draft = await readyDraft(t, ownerB(), customer.id, {
      items: [item({ quantityMilli: 1000, unitPriceCents: 30_000_00 })],
    });
    const result = await check(draft, ownerB());
    expect(result.threshold).toMatchObject({ limitCents: 25_000_00, level: 'exceeded' });
    expect(result.findings).toContainEqual(
      expect.objectContaining({ code: 'threshold_exceeded', severity: 'confirm' }),
    );
  });
});

// ── the example of the design ───────────────────────────────────────────────────────────────

describe('the example of the design (SCR-21, invented names)', () => {
  it('R-GELD-02/03: recipient with contact person, period, three items with discounts, texts with placeholders', async () => {
    const draft = await readInvoice(
      await t.call('POST', '', { session: owner(), body: { contactId: madsen.id } }),
      201,
    );
    const saved = await readInvoice(
      await t.call('PUT', `/${draft.id}`, {
        session: owner(),
        body: {
          revision: draft.revision,
          content: {
            ...contentOf(draft),
            invoiceDate: '2027-03-05',
            servicePeriodStart: '2027-02-01',
            servicePeriodEnd: '2027-02-28',
            reference: 'B-77',
            subject: 'Website-Pflege Februar 2027',
            headerText:
              '{{contact.greeting}},\nfür {{document.service_period}} berechne ich Ihnen:',
            footerText:
              'Bitte überweisen Sie {{document.total}} bis zum {{invoice.due_date}}.\n{{company.owner}}',
            items: [
              item({
                name: 'Website-Pflege',
                description: 'Inhaltspflege und Updates',
                discount: { type: 'percent', basisPoints: 1000 },
              }),
              item({
                name: 'Wartung & Hosting Basic',
                quantityMilli: 1000,
                unit: 'Monat',
                unitPriceCents: 3999,
              }),
              item({
                name: 'Schulung',
                quantityMilli: 1500,
                unitPriceCents: 7000,
                discount: { type: 'amount', cents: 500 },
              }),
            ],
            totalDiscount: { type: 'amount', cents: 999 },
          },
        },
      }),
    );
    expect(saved.items.map((line) => [line.discountCents, line.grossCents])).toEqual([
      [2550, 22950],
      [0, 3999],
      [500, 10000],
    ]);
    expect(saved).toMatchObject({
      subtotalCents: 36949,
      totalDiscountCents: 999,
      grossCents: 35950,
    });
    const invoice = await readInvoice(
      await finalize(t, owner(), saved, { thresholdExceeded: true }),
    );
    expect(invoice.headerTextResolved).toBe(
      'Guten Tag Herr Madsen,\nfür 01.02.2027 – 28.02.2027 berechne ich Ihnen:',
    );
    expect(invoice.footerTextResolved).toBe(
      'Bitte überweisen Sie 359,50\u00a0€ bis zum 19.03.2027.\nJana Petersen',
    );
    expect(invoice).toMatchObject({ grossCents: 35950, openCents: 35950, reference: 'B-77' });
    expect(invoice.items.map((line) => line.grossCents)).toEqual([22950, 3999, 10000]);
  });
});

// ── duplicate ───────────────────────────────────────────────────────────────────────────────

describe('duplicate', () => {
  it('copies recipient, texts with placeholders, items and discounts – new date, no service date', async () => {
    const source = await readyDraft(t, owner(), madsen.id, {
      headerText: '{{contact.greeting}}',
      totalDiscount: { type: 'percent', basisPoints: 500 },
      reference: 'B-1',
    });
    const finalized = await readInvoice(
      await finalize(t, owner(), source, { thresholdExceeded: true }),
    );
    t.bed.clock.advance(24 * 60 * 60 * 1000);
    try {
      const copy = await readInvoice(
        await t.call('POST', `/${finalized.id}/duplicate`, { session: owner() }),
        201,
      );
      expect(copy).toMatchObject({
        status: 'draft',
        number: null,
        invoiceDate: '2027-03-06',
        serviceDate: null,
        servicePeriodStart: null,
        reference: null,
        headerText: '{{contact.greeting}}',
        recipient: finalized.recipient,
        totalDiscount: { type: 'percent', basisPoints: 500 },
        grossCents: finalized.grossCents,
        contactId: madsen.id,
      });
      expect(copy.items.map((line) => line.name)).toEqual(finalized.items.map((line) => line.name));
      const events = await eventsOf(copy.id, 'invoice.draft_created');
      expect(events[0]?.payload).toMatchObject({ source: 'duplicate' });
    } finally {
      t.bed.clock.advance(-24 * 60 * 60 * 1000);
    }
  });
});

// ── PDF ─────────────────────────────────────────────────────────────────────────────────────

describe('PDF', () => {
  it('R-RE-05: a finalized invoice delivers the stored file, never a new one', async () => {
    const draft = await readyDraft(t, owner(), holzwerk.id);
    const invoice = await readInvoice(
      await finalize(t, owner(), draft, { thresholdExceeded: true }),
    );
    const rendered = t.renderer.documents.length;
    const response = await t.call('GET', `/${invoice.id}/pdf`, { session: owner() });
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/pdf');
    expect(response.headers.get('Content-Disposition')).toMatch(/^inline;/);
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(invoice.pdf?.sha256);
    expect(t.renderer.documents.length).toBe(rendered);
    const download = await t.call('GET', `/${invoice.id}/pdf?download=1`, {
      session: owner(),
    });
    expect(download.headers.get('Content-Disposition')).toMatch(/^attachment;/);
  });

  it('R-RE-04: the stored invoice gives back exactly the document that was printed', async () => {
    const draft = await readyDraft(t, owner(), holzwerk.id);
    const invoice = await readInvoice(
      await finalize(t, owner(), draft, { thresholdExceeded: true }),
    );
    const printed = t.renderer.documents.at(-1);
    expect(printed?.number).toBe(invoice.number);
    expect(documentSnapshotOfInvoice(invoice)).toEqual(printed);
    expect(documentSnapshotOfInvoice(draft)).toBeNull();
  });

  it('a draft is rendered fresh, marked as draft and not stored', async () => {
    const draft = await readyDraft(t, owner(), holzwerk.id);
    const filesBefore = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db.select({ n: sql<number>`count(*)::int` }).from(schema.files),
    );
    const response = await t.call('GET', `/${draft.id}/pdf`, { session: owner() });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(new TextDecoder().decode((await response.arrayBuffer()).slice(0, 5))).toBe('%PDF-');
    expect(t.renderer.documents.at(-1)).toMatchObject({ number: null, grossCents: 25500 });
    const filesAfter = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db.select({ n: sql<number>`count(*)::int` }).from(schema.files),
    );
    expect(filesAfter).toEqual(filesBefore);
  });
});
