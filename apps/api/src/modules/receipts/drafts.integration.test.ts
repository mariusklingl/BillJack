// Drafts of receipts: create (empty, own receipt, from a bank line), upload and files, save and
// discard, access of every route. Real PostgreSQL through the testbed.
import { createHash } from 'node:crypto';
import { MAX_UPLOAD_BYTES } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setAllocationState } from '../banking/public.ts';
import {
  auditOf,
  CATEGORY_KEYS,
  categoryId,
  contentOf,
  createContact,
  createTransaction,
  errorOf,
  eventsOf,
  item,
  JPEG,
  newDraft,
  pdf,
  PNG,
  readReceipt,
  readUpload,
  save,
  startReceiptsBed,
  uploadForm,
  type ReceiptsBed,
} from './testing.ts';

let t: ReceiptsBed;
let office: string;
const owner = () => t.sessions.owner;
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

beforeAll(async () => {
  t = await startReceiptsBed();
  office = await categoryId(t, t.bed.workspaces.a, CATEGORY_KEYS.office);
}, 120_000);

afterAll(async () => {
  await t?.bed.close();
});

const upload = async (bytes: Uint8Array | string, name = 'beleg.pdf', session = owner()) =>
  t.call('POST', '/upload', { session, form: uploadForm(bytes, name) });

describe('POST /receipts – a draft without a file', () => {
  it('creates an empty expense draft, raises receipt.draft_created and writes the audit log', async () => {
    const draft = await newDraft(t);
    expect(draft).toMatchObject({
      status: 'draft',
      revision: 1,
      source: 'manual',
      direction: 'expense',
      items: [],
      grossCents: 0,
      openCents: 0,
      file: null,
      finalizedAt: null,
      paymentMethod: 'bank',
      reverseCharge: 'none',
    });
    const events = await eventsOf(t, draft.id, 'receipt.draft_created');
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toEqual({
      receiptId: draft.id,
      direction: 'expense',
      source: 'manual',
      replacesReceiptId: null,
    });
    const audit = await auditOf(t, draft.id);
    expect(audit.map((entry) => entry.summary)).toEqual(['Entwurf eines Ausgabenbelegs angelegt']);
  });

  it('RCP-20/R-GOBD-09: an own receipt starts with today as its date and the source self_made', async () => {
    const draft = await newDraft(t, owner(), { source: 'self_made', direction: 'income' });
    expect(draft).toMatchObject({
      source: 'self_made',
      direction: 'income',
      receiptDate: '2027-03-05',
    });
  });

  it('refuses a transaction source without a line and a line without the source', async () => {
    for (const body of [
      { source: 'transaction' },
      { source: 'manual', transactionId: '0190a000-0000-7000-8000-000000000001' },
      { source: 'unknown' },
    ]) {
      const response = await t.call('POST', '', { session: owner(), body });
      expect(response.status).toBe(400);
      expect((await errorOf(response)).code).toBe('VALIDATION_FAILED');
    }
  });
});

describe('POST /receipts – from a bank line (RCP-09)', () => {
  it('RCP-09: an open line gives a prefilled draft, the direction follows the sign', async () => {
    const line = await createTransaction(t, t.bed.workspaces.a, { amountCents: 4990 });
    const draft = await newDraft(t, owner(), { source: 'transaction', transactionId: line.id });
    expect(draft).toMatchObject({
      source: 'transaction',
      direction: 'expense',
      sourceTransactionId: line.id,
      receiptDate: '2027-03-02',
      counterpartyName: 'Muster Hosting GmbH',
      paymentMethod: 'bank',
      items: [{ categoryId: null, amountCents: 4990 }],
      grossCents: 4990,
    });
    const income = await createTransaction(t, t.bed.workspaces.a, { direction: 'in' });
    expect(
      (await newDraft(t, owner(), { source: 'transaction', transactionId: income.id })).direction,
    ).toBe('income');
  });

  it('RCP-09: a partly allocated line is still open – the item holds what is left', async () => {
    const line = await createTransaction(t, t.bed.workspaces.a, { amountCents: 10_000 });
    await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => setAllocationState(ctx, line.id, 2500));
    const draft = await newDraft(t, owner(), { source: 'transaction', transactionId: line.id });
    expect(draft.items[0]?.amountCents).toBe(2500);
  });

  it('RCP-09: an allocated or an ignored line → RECEIPT_TRANSACTION_NOT_OPEN, no draft', async () => {
    const allocated = await createTransaction(t, t.bed.workspaces.a);
    await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => setAllocationState(ctx, allocated.id, 0));
    const ignored = await createTransaction(t, t.bed.workspaces.a);
    await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db
        .update(schema.transactions)
        .set({ state: 'ignored', ignoreReason: 'own_transfer' })
        .where(eq(schema.transactions.id, ignored.id)),
    );
    for (const line of [allocated, ignored]) {
      const response = await t.call('POST', '', {
        session: owner(),
        body: { source: 'transaction', transactionId: line.id },
      });
      expect(response.status).toBe(409);
      expect((await errorOf(response)).code).toBe('RECEIPT_TRANSACTION_NOT_OPEN');
    }
    const count = await t.bed.inWorkspace(
      t.bed.workspaces.a,
      async (ctx) =>
        (
          await ctx.db
            .select()
            .from(schema.receipts)
            .where(eq(schema.receipts.sourceTransactionId, allocated.id))
        ).length,
    );
    expect(count).toBe(0);
  });

  it('a line of another workspace and an unknown line are not found', async () => {
    const foreign = await createTransaction(t, t.bed.workspaces.b);
    for (const transactionId of [foreign.id, '0190a000-0000-7000-8000-000000000001']) {
      const response = await t.call('POST', '', {
        session: owner(),
        body: { source: 'transaction', transactionId },
      });
      expect(response.status).toBe(404);
    }
  });
});

describe('POST /receipts/upload (R-BEL-02)', () => {
  it('R-BEL-02: stores the file unchanged (hash checked), makes a draft and tells there is no duplicate yet', async () => {
    const bytes = pdf('erste');
    const { receipt, duplicates } = await readUpload(await upload(bytes, 'Rechnung März.pdf'));
    expect(duplicates).toEqual([]);
    expect(receipt).toMatchObject({ status: 'draft', source: 'upload', direction: 'expense' });
    expect(receipt.file).toMatchObject({
      name: 'Rechnung März.pdf',
      mime: 'application/pdf',
      sizeBytes: bytes.length,
      sha256: sha256(bytes),
    });
    const stored = await t.call('GET', `/${receipt.id}/file`, { session: owner() });
    expect(stored.status).toBe(200);
    expect(sha256(new Uint8Array(await stored.arrayBuffer()))).toBe(sha256(bytes));
  });

  it('R-BEL-02: the same file twice → the second upload works and names the first receipt', async () => {
    const bytes = pdf('doppelt');
    const first = await readUpload(await upload(bytes));
    const second = await readUpload(await upload(bytes, 'andere-endung.pdf'));
    expect(second.receipt.id).not.toBe(first.receipt.id);
    expect(second.duplicates).toEqual([
      {
        receiptId: first.receipt.id,
        reason: 'same_file',
        status: 'draft',
        number: null,
        counterpartyName: null,
        receiptDate: null,
        grossCents: 0,
      },
    ]);
    // The first receipt now sees the second one, too.
    const check = await t.call('GET', `/${first.receipt.id}/check`, { session: owner() });
    expect(((await check.json()) as { duplicates: { receiptId: string }[] }).duplicates).toEqual([
      expect.objectContaining({ receiptId: second.receipt.id, reason: 'same_file' }),
    ]);
  });

  it('PDF, PNG and JPEG are accepted – the type comes from the content, not the name', async () => {
    expect((await readUpload(await upload(pdf('typ-pdf'), 'a.png'))).receipt.file?.mime).toBe(
      'application/pdf',
    );
    expect((await readUpload(await upload(PNG, 'b.pdf'))).receipt.file?.mime).toBe('image/png');
    expect((await readUpload(await upload(JPEG, 'c.pdf'))).receipt.file?.mime).toBe('image/jpeg');
  });

  it('an executable, HTML and an empty file are refused with 415, whatever the name says', async () => {
    const executable = Uint8Array.from([
      0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00,
    ]);
    const before = await t.bed.inWorkspace(
      t.bed.workspaces.a,
      async (ctx) => (await ctx.db.select().from(schema.receipts)).length,
    );
    for (const [content, name] of [
      [executable, 'beleg.pdf'],
      ['<html><body><script>alert(1)</script></body></html>', 'beleg.pdf'],
      [new Uint8Array(0), 'leer.pdf'],
      ['just text', 'text.pdf'],
    ] as const) {
      const response = await upload(content, name);
      expect(response.status).toBe(415);
      expect((await errorOf(response)).code).toBe('UNSUPPORTED_FILE_TYPE');
    }
    const after = await t.bed.inWorkspace(
      t.bed.workspaces.a,
      async (ctx) => (await ctx.db.select().from(schema.receipts)).length,
    );
    expect(after).toBe(before);
  });

  it('a file over the limit → 413, no draft', async () => {
    const big = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    big.set(pdf('gross'));
    const response = await upload(big);
    expect(response.status).toBe(413);
    expect(await errorOf(response)).toMatchObject({
      code: 'PAYLOAD_TOO_LARGE',
      message: 'File too large',
      details: { maxBytes: MAX_UPLOAD_BYTES },
    });
  });

  it('refuses a form without a file or with an unknown direction', async () => {
    const noFile = new FormData();
    noFile.append('direction', 'expense');
    const a = await t.call('POST', '/upload', { session: owner(), form: noFile });
    expect(a.status).toBe(400);
    const b = await t.call('POST', '/upload', {
      session: owner(),
      form: uploadForm(pdf('richtung'), 'x.pdf', { direction: 'sideways' }),
    });
    expect(b.status).toBe(400);
    expect((await errorOf(b)).code).toBe('VALIDATION_FAILED');
  });

  it('takes the direction of the form: an income receipt', async () => {
    const response = await t.call('POST', '/upload', {
      session: owner(),
      form: uploadForm(pdf('einnahme'), 'x.pdf', { direction: 'income' }),
    });
    expect((await readUpload(response)).receipt.direction).toBe('income');
  });
});

describe('the file of a draft', () => {
  it('serves inline for the preview and as an attachment with download=1, through the safe headers', async () => {
    const { receipt } = await readUpload(await upload(pdf('lieferung'), 'Beleg "1".pdf'));
    const inline = await t.call('GET', `/${receipt.id}/file`, { session: owner() });
    expect(inline.headers.get('Content-Type')).toBe('application/pdf');
    expect(inline.headers.get('Content-Disposition')).toMatch(/^inline;/);
    expect(inline.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(inline.headers.get('Content-Security-Policy')).toBe("default-src 'none'; sandbox");
    const download = await t.call('GET', `/${receipt.id}/file?download=1`, { session: owner() });
    expect(download.headers.get('Content-Disposition')).toMatch(/^attachment;/);
    const invalid = await t.call('GET', `/${receipt.id}/file?download=yes`, { session: owner() });
    expect(invalid.status).toBe(400);
  });

  it('PUT replaces the file of a draft (answer as the upload), DELETE takes it off', async () => {
    const { receipt } = await readUpload(await upload(pdf('alt')));
    const bytes = pdf('neu');
    const replaced = await readUpload(
      await t.call('PUT', `/${receipt.id}/file`, {
        session: owner(),
        form: uploadForm(bytes, 'neu.pdf'),
      }),
      200,
    );
    expect(replaced.receipt.id).toBe(receipt.id);
    expect(replaced.receipt.file?.sha256).toBe(sha256(bytes));
    expect(replaced.receipt.revision).toBe(receipt.revision);

    const removed = await readReceipt(
      await t.call('DELETE', `/${receipt.id}/file`, { session: owner() }),
    );
    expect(removed.file).toBeNull();
    const none = await t.call('GET', `/${receipt.id}/file`, { session: owner() });
    expect(none.status).toBe(404);
  });

  it('PUT with a file that is not allowed is refused and the draft keeps its file', async () => {
    const { receipt } = await readUpload(await upload(pdf('bleibt')));
    const response = await t.call('PUT', `/${receipt.id}/file`, {
      session: owner(),
      form: uploadForm('<html></html>', 'x.pdf'),
    });
    expect(response.status).toBe(415);
    const again = await readReceipt(await t.call('GET', `/${receipt.id}`, { session: owner() }));
    expect(again.file?.sha256).toBe(receipt.file?.sha256);
  });
});

describe('PUT /receipts/:id – saving a draft', () => {
  it('R-BEL-01: the server calculates the total from the items; a sent total is ignored', async () => {
    const draft = await newDraft(t);
    const saved = await t.call('PUT', `/${draft.id}`, {
      session: owner(),
      body: {
        revision: draft.revision,
        content: {
          ...contentOf(draft),
          grossCents: 1,
          items: [item(office, 2380), item(office, 1120)],
        },
      },
    });
    const receipt = await readReceipt(saved);
    expect(receipt.grossCents).toBe(3500);
    expect(receipt.items.map((line) => line.position)).toEqual([1, 2]);
    expect(receipt.items[0]?.categoryName).toBe('Bürobedarf, Porto, Fachliteratur');
    expect(receipt.revision).toBe(draft.revision + 1);
  });

  it('R-BEL-04/R-BEL-10: the stated tax is stored and never deducted; 30 % of 49,90 € private = 14,97 €', async () => {
    const draft = await newDraft(t);
    const receipt = await save(t, draft, {
      items: [item(office, 4990, { privateSharePct: 30, statedTax: { rateBp: 1900, cents: 797 } })],
    });
    expect(receipt.grossCents).toBe(4990);
    expect(receipt.items[0]).toMatchObject({
      amountCents: 4990,
      privateSharePct: 30,
      privateCents: 1497,
      statedTax: { rateBp: 1900, cents: 797 },
    });
  });

  it('an item without an amount keeps private part 0 and counts 0 in the total', async () => {
    const draft = await newDraft(t);
    const receipt = await save(t, draft, {
      items: [item(office, null, { privateSharePct: 50 }), item(null, 700)],
    });
    expect(receipt.grossCents).toBe(700);
    expect(receipt.items[0]).toMatchObject({ amountCents: null, privateCents: 0 });
  });

  it('another revision → RECEIPT_DRAFT_STALE and nothing is changed', async () => {
    const draft = await newDraft(t);
    const first = await save(t, draft, { number: 'A-1' });
    const response = await t.call('PUT', `/${draft.id}`, {
      session: owner(),
      body: { revision: draft.revision, content: { ...contentOf(first), number: 'A-2' } },
    });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      code: 'RECEIPT_DRAFT_STALE',
      message: 'The draft was changed in the meantime',
    });
    const current = await readReceipt(await t.call('GET', `/${draft.id}`, { session: owner() }));
    expect(current.number).toBe('A-1');
    expect(current.revision).toBe(first.revision);
  });

  it('saving raises no event and writes no audit entry (a draft counts nowhere)', async () => {
    const draft = await newDraft(t);
    await save(t, draft, { number: 'X-1' });
    expect(await eventsOf(t, draft.id)).toHaveLength(1);
    expect(await auditOf(t, draft.id)).toHaveLength(1);
  });

  it('the other side is taken from the chosen contact when no name is typed', async () => {
    const contactId = await createContact(t, t.bed.workspaces.a, 'Lindgrün Gartenbau');
    const draft = await newDraft(t);
    const receipt = await save(t, draft, { contactId, counterpartyName: null });
    expect(receipt).toMatchObject({ contactId, counterpartyName: 'Lindgrün Gartenbau' });
    const typed = await save(t, receipt, { counterpartyName: 'Lindgrün (Rechnungsstelle)' });
    expect(typed.counterpartyName).toBe('Lindgrün (Rechnungsstelle)');
  });

  it('a contact or category of another workspace, or an unknown one, is refused with the path', async () => {
    const draft = await newDraft(t);
    const foreignContact = await createContact(t, t.bed.workspaces.b);
    const foreignCategory = await categoryId(t, t.bed.workspaces.b, CATEGORY_KEYS.office);
    const send = (changes: object) =>
      t.call('PUT', `/${draft.id}`, {
        session: owner(),
        body: { revision: draft.revision, content: { ...contentOf(draft), ...changes } },
      });
    for (const [changes, path] of [
      [{ contactId: foreignContact }, 'content.contactId'],
      [{ contactId: '0190a000-0000-7000-8000-000000000001' }, 'content.contactId'],
      [{ items: [item(office, 100), item(foreignCategory, 100)] }, 'content.items.1.categoryId'],
    ] as const) {
      const response = await send(changes);
      expect(response.status).toBe(400);
      expect(await errorOf(response)).toMatchObject({
        code: 'VALIDATION_FAILED',
        details: { issues: [{ path, message: 'Unknown in this workspace' }] },
      });
    }
  });

  it('refuses what the schema or the storage rules cannot take, with the field path', async () => {
    const draft = await newDraft(t);
    const send = (content: object, revision = draft.revision) =>
      t.call('PUT', `/${draft.id}`, { session: owner(), body: { revision, content } });
    const base = contentOf(draft);
    const cases: [object, string, number?][] = [
      [{ ...base, items: [item(office, 0)] }, 'content.items.0.amountCents'],
      [
        { ...base, items: [item(office, 100, { privateSharePct: 101 })] },
        'content.items.0.privateSharePct',
      ],
      [{ ...base, receiptDate: '04.03.2027' }, 'content.receiptDate'],
      // R-BEL-09: a day and a period exclude each other – the database would refuse it as well
      [
        {
          ...base,
          serviceDate: '2027-03-01',
          servicePeriodStart: '2027-03-01',
          servicePeriodEnd: '2027-03-31',
        },
        'content.serviceDate',
      ],
      [
        { ...base, servicePeriodStart: '2027-03-31', servicePeriodEnd: '2027-03-01' },
        'content.servicePeriodEnd',
      ],
      [
        { ...base, items: [item(office, 100, { statedTax: { rateBp: 1900, cents: 101 } })] },
        'content.items.0.statedTax.cents',
      ],
    ];
    for (const [content, path] of cases) {
      const response = await send(content);
      expect(response.status, path).toBe(400);
      const error = await errorOf(response);
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(JSON.stringify(error.details)).toContain(path);
    }
    expect((await send(base, 0)).status).toBe(400);
  });

  it('R-BEL-03: texts are data – formulas and markup come back unchanged', async () => {
    const draft = await newDraft(t);
    const nasty = {
      counterpartyName: '=HYPERLINK("http://evil.example","x")',
      number: '@SUM(1)',
      notes: '<script>alert(1)</script>',
      tags: ['+cmd|calc'],
    };
    const saved = await save(t, draft, nasty);
    expect(saved).toMatchObject(nasty);
    const read = await readReceipt(await t.call('GET', `/${draft.id}`, { session: owner() }));
    expect(read).toMatchObject(nasty);
  });
});

describe('DELETE /receipts/:id – discarding a draft', () => {
  it('removes the draft with its items, raises receipt.draft_discarded, keeps the file stored', async () => {
    const { receipt } = await readUpload(await upload(pdf('verwerfen')));
    const draft = await save(t, receipt, { items: [item(office, 500)] });
    const response = await t.call('DELETE', `/${draft.id}`, { session: owner() });
    expect(response.status).toBe(204);
    expect((await t.call('GET', `/${draft.id}`, { session: owner() })).status).toBe(404);
    expect(await eventsOf(t, draft.id, 'receipt.draft_discarded')).toHaveLength(1);
    const items = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db.select().from(schema.receiptItems).where(eq(schema.receiptItems.receiptId, draft.id)),
    );
    expect(items).toEqual([]);
    const stored = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db
        .select()
        .from(schema.files)
        .where(eq(schema.files.id, receipt.file?.id ?? '')),
    );
    expect(stored).toHaveLength(1);
  });
});

describe('access of every route', () => {
  const EMPTY_CONTENT = {
    direction: 'expense',
    number: null,
    receiptDate: null,
    contactId: null,
    counterpartyName: null,
    serviceDate: null,
    servicePeriodStart: null,
    servicePeriodEnd: null,
    dueDate: null,
    isRecurring: false,
    original: null,
    reverseCharge: 'none',
    paymentMethod: 'bank',
    paidOn: null,
    selfMade: null,
    tags: [],
    notes: null,
    items: [],
  };

  const ROUTES: {
    method: string;
    path: (id: string) => string;
    write: boolean;
    body?: () => object;
  }[] = [
    { method: 'GET', path: () => '', write: false },
    { method: 'GET', path: () => '/summary', write: false },
    { method: 'GET', path: () => '/export', write: false },
    { method: 'POST', path: () => '', write: true, body: () => ({ source: 'manual' }) },
    { method: 'GET', path: (id) => `/${id}`, write: false },
    {
      method: 'PUT',
      path: (id) => `/${id}`,
      write: true,
      body: () => ({ revision: 1, content: EMPTY_CONTENT }),
    },
    { method: 'DELETE', path: (id) => `/${id}`, write: true },
    { method: 'GET', path: (id) => `/${id}/check`, write: false },
    { method: 'GET', path: (id) => `/${id}/file`, write: false },
    { method: 'DELETE', path: (id) => `/${id}/file`, write: true },
    { method: 'POST', path: (id) => `/${id}/finalize`, write: true, body: () => ({ revision: 1 }) },
    {
      method: 'POST',
      path: (id) => `/${id}/cancel`,
      write: true,
      body: () => ({ reason: 'Test' }),
    },
  ];

  it('without a session every route answers 401', async () => {
    const draft = await newDraft(t);
    const routes = [
      ...ROUTES,
      { method: 'POST', path: () => '/upload', write: true },
      { method: 'PUT', path: (id: string) => `/${id}/file`, write: true },
    ];
    for (const route of routes) {
      const response = await t.call(route.method, route.path(draft.id), {
        ...('body' in route && route.body ? { body: route.body() } : {}),
      });
      expect(response.status, `${route.method} ${route.path(draft.id)}`).toBe(401);
    }
  });

  it('the role "read only" may read but every writing route answers 403', async () => {
    const draft = await newDraft(t);
    const session = t.sessions.readonly;
    for (const route of ROUTES.filter((candidate) => candidate.write)) {
      const response = await t.call(route.method, route.path(draft.id), {
        session,
        ...(route.body ? { body: route.body() } : {}),
      });
      expect(response.status, `${route.method} ${route.path(draft.id)}`).toBe(403);
    }
    expect((await t.call('POST', '/upload', { session, form: uploadForm(pdf('ro')) })).status).toBe(
      403,
    );
    expect(
      (await t.call('PUT', `/${draft.id}/file`, { session, form: uploadForm(pdf('ro')) })).status,
    ).toBe(403);
    for (const path of ['', '/summary', '/export', `/${draft.id}`, `/${draft.id}/check`]) {
      expect((await t.call('GET', path, { session })).status, path).toBe(200);
    }
  });

  it('a receipt of another workspace is 404 on every route that names it', async () => {
    const mine = await readUpload(await upload(pdf('fremd')));
    const session = t.sessions.ownerB;
    const id = mine.receipt.id;
    for (const route of ROUTES.filter(
      (candidate) => candidate.path(id) !== '' && candidate.path(id).includes(id),
    )) {
      const response = await t.call(route.method, route.path(id), {
        session,
        ...(route.body ? { body: route.body() } : {}),
      });
      expect(response.status, `${route.method} ${route.path(id)}`).toBe(404);
    }
    const put = await t.call('PUT', `/${id}/file`, { session, form: uploadForm(pdf('x')) });
    expect(put.status).toBe(404);
    // …and it is still there for its owner, untouched
    const again = await readReceipt(await t.call('GET', `/${id}`, { session: owner() }));
    expect(again.file?.sha256).toBe(mine.receipt.file?.sha256);
    // the other workspace sees none of mine in its list
    const list = (await (await t.call('GET', '', { session })).json()) as { items: unknown[] };
    expect(list.items).toEqual([]);
  });
});
