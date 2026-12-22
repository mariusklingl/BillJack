// Transactions against a real PostgreSQL: list, filters, sorting, cursor, sums, detail, manual
// entries (BNK-06), the note, ignoring, and what `public.ts` gives to banking and the allocation.
import {
  transactionDetailSchema,
  transactionListResponseSchema,
  transactionSchema,
  transactionSummaryResponseSchema,
  type Transaction,
} from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '../../kernel/index.ts';
import * as banking from './public.ts';
import {
  auditOf,
  createAccount,
  errorOf,
  eventsOf,
  importFile,
  n26File,
  sqlStateOf,
  startBankBed,
  type BankBed,
} from './testing.ts';

let t: BankBed;
let accountId: string;
let otherId: string;
let cashId: string;
const owner = () => t.sessions.owner;
const workspaceA = () => t.bed.workspaces.a;

const list = async (query: string, session = owner()) => {
  const response = await t.call('GET', `/transactions?${query}`, { session });
  expect(response.status).toBe(200);
  return transactionListResponseSchema.parse(await response.json());
};

const summary = async (query: string) => {
  const response = await t.call('GET', `/transactions/summary?${query}`, { session: owner() });
  expect(response.status).toBe(200);
  return transactionSummaryResponseSchema.parse(await response.json());
};

const byReference = async (reference: string): Promise<Transaction> => {
  const { items } = await list(`accountId=${accountId}&q=${encodeURIComponent(reference)}`);
  const found = items[0];
  if (!found) throw new Error(`no transaction ${reference}`);
  return found;
};

/** The body of `/ignore` (R-EUR-05: a reason is required). */
const OWN_TRANSFER = { reason: 'own_transfer' } as const;

const post = (path: string, session = owner(), body?: unknown) =>
  t.call('POST', path, { session, ...(body === undefined ? {} : { body }) });

beforeAll(async () => {
  t = await startBankBed();
  accountId = (await createAccount(t, { name: 'Listenkonto' })).id;
  otherId = (await createAccount(t, { name: 'Zweitkonto' })).id;
  await importFile(
    t,
    accountId,
    n26File(
      {
        date: '2027-01-05',
        amount: '-100.00',
        name: 'Muster Hosting GmbH',
        reference: 'RE 1001 Hosting',
      },
      {
        date: '2027-01-12',
        amount: '250.00',
        name: 'Holzwerk GmbH',
        reference: 'RE 1002 Wartung',
        type: 'Credit Transfer',
      },
      {
        date: '2027-01-12',
        amount: '-19.99',
        name: 'CLOUD TOOLS INC',
        reference: 'Abo Januar',
        type: 'Presentment',
      },
      { date: '2027-02-03', amount: '-5.00', name: 'Büro Müller', reference: 'Papier' },
      { date: '2027-02-20', amount: '0.31', name: 'Cashback', reference: 'Reward', type: 'Reward' },
    ),
  );
  await importFile(
    t,
    otherId,
    n26File({
      date: '2027-01-15',
      amount: '-42.00',
      name: 'Anderes Konto Händler',
      reference: 'Ding',
    }),
  );
  cashId = (await api.listPaymentAccounts()).find((a) => a.kind === 'cash')?.id ?? '';
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

const inA = <T>(fn: (ctx: Ctx) => Promise<T>): Promise<T> =>
  t.bed.inWorkspace(t.bed.workspaces.a, fn);

/** `public.ts` as another module calls it – each call is its own unit of work. */
const api = {
  getTransaction: (id: string) => inA((ctx) => banking.getTransaction(ctx, id)),
  setAllocationState: (id: string, openCents: number) =>
    inA((ctx) => banking.setAllocationState(ctx, id, openCents)),
  listOpenTransactions: (filter: banking.OpenTransactionFilter = {}) =>
    inA((ctx) => banking.listOpenTransactions(ctx, filter)),
  createManualTransaction: (input: Parameters<typeof banking.createManualTransaction>[1]) =>
    inA((ctx) => banking.createManualTransaction(ctx, input)),
  listPaymentAccounts: () => inA((ctx) => banking.listPaymentAccounts(ctx)),
};

describe('access', () => {
  it('401 without a session, 404 for another workspace, 403 when read-only writes', async () => {
    const one = await byReference('Papier');
    expect((await t.call('GET', '/transactions')).status).toBe(401);
    expect((await t.call('GET', '/transactions/summary')).status).toBe(401);
    expect((await t.call('GET', `/transactions/${one.id}`)).status).toBe(401);
    expect((await t.call('POST', '/transactions', { body: {} })).status).toBe(401);
    expect(
      (await t.call('PATCH', `/transactions/${one.id}`, { body: { note: null } })).status,
    ).toBe(401);
    expect(
      (await t.call('POST', `/transactions/${one.id}/ignore`, { body: OWN_TRANSFER })).status,
    ).toBe(401);
    expect((await t.call('POST', `/transactions/${one.id}/unignore`)).status).toBe(401);

    const asB = t.sessions.ownerB;
    expect((await t.call('GET', `/transactions/${one.id}`, { session: asB })).status).toBe(404);
    expect(
      (await t.call('PATCH', `/transactions/${one.id}`, { session: asB, body: { note: 'x' } }))
        .status,
    ).toBe(404);
    expect((await post(`/transactions/${one.id}/ignore`, asB, OWN_TRANSFER)).status).toBe(404);
    expect((await post(`/transactions/${one.id}/unignore`, asB)).status).toBe(404);
    const manualInForeignAccount = await post('/transactions', asB, {
      accountId,
      bookingDate: '2027-03-01',
      direction: 'in',
      amountCents: 100,
      counterpartyName: null,
      reference: null,
    });
    expect(manualInForeignAccount.status).toBe(404);
    expect((await list('', asB)).items).toHaveLength(0);

    const ro = t.sessions.readonly;
    expect((await t.call('GET', `/transactions/${one.id}`, { session: ro })).status).toBe(200);
    expect((await t.call('GET', '/transactions/summary', { session: ro })).status).toBe(200);
    expect(
      (await t.call('PATCH', `/transactions/${one.id}`, { session: ro, body: { note: 'x' } }))
        .status,
    ).toBe(403);
    expect((await post(`/transactions/${one.id}/ignore`, ro, OWN_TRANSFER)).status).toBe(403);
    expect((await post(`/transactions/${one.id}/unignore`, ro)).status).toBe(403);
    expect(
      (
        await post('/transactions', ro, {
          accountId,
          bookingDate: '2027-03-01',
          direction: 'in',
          amountCents: 100,
          counterpartyName: null,
          reference: null,
        })
      ).status,
    ).toBe(403);
  });

  it('rejects invalid queries and bodies', async () => {
    expect((await t.call('GET', '/transactions?tab=nope', { session: owner() })).status).toBe(400);
    expect((await t.call('GET', '/transactions?from=2027-1-1', { session: owner() })).status).toBe(
      400,
    );
    expect((await t.call('GET', '/transactions?cursor=zzz', { session: owner() })).status).toBe(
      400,
    );
    expect((await t.call('GET', '/transactions/not-an-id', { session: owner() })).status).toBe(400);
    expect((await post('/transactions', owner(), { accountId })).status).toBe(400);
  });
});

describe('list, filters, sorting, sums', () => {
  it('newest first by default; the tab "all" of one account', async () => {
    const { items } = await list(`accountId=${accountId}`);
    expect(items.map((item) => item.bookingDate)).toEqual([
      '2027-02-20',
      '2027-02-03',
      '2027-01-12',
      '2027-01-12',
      '2027-01-05',
    ]);
    for (const item of items) transactionSchema.parse(item);
  });

  it('without an account, all accounts are listed', async () => {
    expect((await list('limit=200')).items.length).toBeGreaterThanOrEqual(6);
  });

  it('search: every word must occur in counterparty or reference, case-insensitive, umlauts as typed', async () => {
    expect((await list(`accountId=${accountId}&q=hosting`)).items).toHaveLength(1);
    expect((await list(`accountId=${accountId}&q=re+holzwerk`)).items).toHaveLength(1);
    expect((await list(`accountId=${accountId}&q=B%C3%9CRO`)).items).toHaveLength(1);
    expect((await list(`accountId=${accountId}&q=re+cloud`)).items).toHaveLength(0);
    // Wildcards of a search are not wildcards.
    expect((await list(`accountId=${accountId}&q=%25`)).items).toHaveLength(0);
    expect((await list(`accountId=${accountId}&q=_`)).items).toHaveLength(0);
  });

  it('period and direction', async () => {
    expect((await list(`accountId=${accountId}&from=2027-01-12&to=2027-02-03`)).items).toHaveLength(
      3,
    );
    expect(
      (await list(`accountId=${accountId}&direction=in`)).items.map((i) => i.amountCents),
    ).toEqual([31, 25_000]);
    expect((await list(`accountId=${accountId}&direction=out`)).items).toHaveLength(3);
  });

  it('sorting by amount and date, both ways', async () => {
    const amounts = async (sort: string) =>
      (await list(`accountId=${accountId}&sort=${sort}`)).items.map((i) => i.amountCents);
    expect(await amounts('amount')).toEqual([-10_000, -1999, -500, 31, 25_000]);
    expect(await amounts('-amount')).toEqual([25_000, 31, -500, -1999, -10_000]);
    const dates = (await list(`accountId=${accountId}&sort=date`)).items.map((i) => i.bookingDate);
    expect(dates[0]).toBe('2027-01-05');
    expect(dates.at(-1)).toBe('2027-02-20');
  });

  it.each(['-date', 'date', '-amount', 'amount'])(
    'pages by cursor with a second key, no line twice or missing (%s)',
    async (sort) => {
      // Two lines of 2027-01-12 share a date: only the second key keeps the pages apart.
      const seen: string[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 10; page += 1) {
        const result = await list(
          `accountId=${accountId}&sort=${sort}&limit=2${cursor ? `&cursor=${cursor}` : ''}`,
        );
        seen.push(...result.items.map((item) => item.id));
        cursor = result.nextCursor;
        if (!cursor) break;
      }
      const all = (await list(`accountId=${accountId}&sort=${sort}&limit=200`)).items.map(
        (i) => i.id,
      );
      expect(seen).toEqual(all);
      expect(new Set(seen).size).toBe(5);
    },
  );

  it('a cursor belongs to its sorting', async () => {
    const page = await list(`accountId=${accountId}&limit=1`);
    const wrong = await t.call(
      'GET',
      `/transactions?accountId=${accountId}&limit=1&sort=amount&cursor=${page.nextCursor}`,
      { session: owner() },
    );
    expect(wrong.status).toBe(400);
  });

  it('the summary matches the list under the same filter', async () => {
    expect(await summary(`accountId=${accountId}`)).toEqual({
      count: 5,
      openCount: 5,
      sumCents: -10_000 + 25_000 - 1999 - 500 + 31,
      inCents: 25_031,
      outCents: -12_499,
    });
    const filtered = await summary(`accountId=${accountId}&direction=out&q=hosting`);
    expect(filtered).toMatchObject({ count: 1, sumCents: -10_000, inCents: 0, outCents: -10_000 });
    expect(await summary(`accountId=${accountId}&tab=allocated`)).toMatchObject({
      count: 0,
      sumCents: 0,
    });
  });
});

describe('detail and R-BANK-05', () => {
  it('shows the line as delivered; a manual entry has none', async () => {
    const line = await byReference('Papier');
    const detail = transactionDetailSchema.parse(
      await (await t.call('GET', `/transactions/${line.id}`, { session: owner() })).json(),
    );
    expect(detail.raw).toMatchObject({ 'Partner Name': 'Büro Müller', 'Amount (EUR)': '-5.00' });
    expect(detail.import?.fileName).toBe('export.csv');
  });

  it('PATCH changes only the note; amount and the rest in the body are refused or ignored', async () => {
    const line = await byReference('Papier');
    const response = await t.call('PATCH', `/transactions/${line.id}`, {
      session: owner(),
      body: { note: 'Büromaterial, Beleg folgt', amountCents: -1 },
    });
    expect(transactionSchema.parse(await response.json())).toMatchObject({
      note: 'Büromaterial, Beleg folgt',
      amountCents: -500,
      reference: 'Papier',
    });
    const cleared = await t.call('PATCH', `/transactions/${line.id}`, {
      session: owner(),
      body: { note: null },
    });
    expect(transactionSchema.parse(await cleared.json()).note).toBeNull();
    expect(
      (await t.call('PATCH', `/transactions/${line.id}`, { session: owner(), body: {} })).status,
    ).toBe(400);
    // The change is on record – without the text of the note.
    const audit = await auditOf(t, 'transaction', line.id);
    expect(audit.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(audit)).not.toContain('Büromaterial');
    // … as its own event: the state of the transaction did not change.
    const noted = await eventsOf(t, line.id, 'bank.transaction_note_changed');
    expect(noted.map((event) => event.payload)).toEqual([
      { transactionId: line.id, hasNote: true },
      { transactionId: line.id, hasNote: false },
    ]);
    expect(await eventsOf(t, line.id, 'bank.transaction_state_changed')).toHaveLength(0);
  });

  it('the database refuses a direct change of the amount (BJ001)', async () => {
    const line = await byReference('RE 1001');
    let state: string | undefined;
    try {
      await t.bed.inWorkspace(workspaceA(), (ctx) =>
        ctx.db.execute(sql`update transactions set amount_cents = -1 where id = ${line.id}`),
      );
    } catch (error) {
      state = sqlStateOf(error);
    }
    expect(state).toBe('BJ001');
  });
});

describe('manual entries (BNK-06)', () => {
  const body = (accountId: string, overrides: Record<string, unknown> = {}) => ({
    accountId,
    bookingDate: '2027-03-01',
    direction: 'out',
    amountCents: 1250,
    counterpartyName: 'Kiosk am Hafen',
    reference: 'Briefmarken',
    ...overrides,
  });

  it('out is negative, in is positive; type is cash in the cash box, otherwise other', async () => {
    const out = transactionSchema.parse(
      await (await post('/transactions', owner(), body(otherId))).json(),
    );
    expect(out).toMatchObject({
      amountCents: -1250,
      openCents: 1250,
      state: 'open',
      type: 'other',
      importId: null,
      counterpartyIban: null,
      original: null,
    });

    await post('/transactions', owner(), body(cashId, { direction: 'in', amountCents: 10_000 }));
    const cash = transactionSchema.parse(
      await (await post('/transactions', owner(), body(cashId))).json(),
    );
    expect(cash).toMatchObject({ amountCents: -1250, type: 'cash' });

    const events = await eventsOf(t, out.id, 'bank.transaction_recorded');
    expect(events.map((e) => e.payload)).toEqual([
      { transactionId: out.id, accountId: otherId, bookingDate: '2027-03-01', amountCents: -1250 },
    ]);
    expect((await auditOf(t, 'transaction', out.id)).map((e) => e.action)).toEqual([
      'bank.transaction_recorded',
    ]);
    expect(JSON.stringify(await auditOf(t, 'transaction', out.id))).not.toContain('Briefmarken');
  });

  it('is found by search, and formula or markup text stays text', async () => {
    const texts = ['=1+1', '<script>alert(1)</script>', '@SUM(1)'];
    for (const text of texts) {
      const response = await post(
        '/transactions',
        owner(),
        body(otherId, { counterpartyName: text, reference: text, amountCents: 100 }),
      );
      expect(response.status).toBe(201);
      expect(transactionSchema.parse(await response.json())).toMatchObject({
        counterpartyName: text,
        reference: text,
      });
    }
    const found = await list(`accountId=${otherId}&q=${encodeURIComponent('<script>')}`);
    expect(found.items.map((i) => i.counterpartyName)).toEqual(['<script>alert(1)</script>']);
  });

  it('validates amount, date and the account', async () => {
    for (const bad of [
      { amountCents: 0 },
      { amountCents: -5 },
      { amountCents: 1.5 },
      { bookingDate: '2027-02-30' },
      { direction: 'sideways' },
    ]) {
      expect((await post('/transactions', owner(), body(otherId, bad))).status).toBe(400);
    }
    expect(
      (await post('/transactions', owner(), body('018f3a4e-7c1b-7d2a-9b3c-0123456789ab'))).status,
    ).toBe(404);
  });

  it('is not possible on an archived account', async () => {
    const empty = await createAccount(t, { name: 'Archivkonto' });
    await post(`/accounts/${empty.id}/archive`);
    const response = await post('/transactions', owner(), body(empty.id));
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe('BANK_ACCOUNT_ARCHIVED');
  });

  // The clock of the testbed stands at 05.03.2027: 23.02. is ten days back, 22.02. eleven.
  it('R-GOBD-08 a cash entry dated more than ten days back needs a reason', async () => {
    const late = body(cashId, { direction: 'in', bookingDate: '2027-02-22', reference: 'Spät' });
    const refused = await post('/transactions', owner(), late);
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({
      error: { code: 'BANK_CASH_LATE_REASON_REQUIRED', details: { days: 11, limitDays: 10 } },
    });
    expect((await list(`accountId=${cashId}&q=Spät`)).items).toEqual([]);
    expect((await post('/transactions', owner(), { ...late, lateReason: '   ' })).status).toBe(400);

    const accepted = await post('/transactions', owner(), {
      ...late,
      lateReason: 'Quittung lag im Handschuhfach',
    });
    expect(accepted.status).toBe(201);
    const row = transactionSchema.parse(await accepted.json());
    expect(row.lateReason).toBe('Quittung lag im Handschuhfach');
    const detail = await t.call('GET', `/transactions/${row.id}`, { session: owner() });
    expect(transactionSchema.parse(await detail.json()).lateReason).toBe(
      'Quittung lag im Handschuhfach',
    );
    // The reason is free text of a person: it stays out of the audit log.
    expect(JSON.stringify(await auditOf(t, 'transaction', row.id))).not.toContain('Handschuhfach');
  });

  it('R-GOBD-08 ten days back is still in time; other accounts never need a reason', async () => {
    const inTime = await post(
      '/transactions',
      owner(),
      body(cashId, { direction: 'in', bookingDate: '2027-02-23' }),
    );
    expect(inTime.status).toBe(201);
    expect(transactionSchema.parse(await inTime.json()).lateReason).toBeNull();

    // A reason sent without need is not kept: it would claim a late entry that is none.
    const needless = await post(
      '/transactions',
      owner(),
      body(cashId, { direction: 'in', lateReason: 'ohne Anlass' }),
    );
    expect(transactionSchema.parse(await needless.json()).lateReason).toBeNull();
    const bank = await post(
      '/transactions',
      owner(),
      body(otherId, { bookingDate: '2026-11-01', lateReason: 'ohne Anlass' }),
    );
    expect(bank.status).toBe(201);
    expect(transactionSchema.parse(await bank.json()).lateReason).toBeNull();
  });

  it('R-GOBD-08 the reason of a late entry never changes afterwards (R-BANK-05)', async () => {
    const response = await post('/transactions', owner(), {
      ...body(cashId, { direction: 'in', bookingDate: '2027-01-15' }),
      lateReason: 'Nachtrag aus dem Kassenzettel',
    });
    const row = transactionSchema.parse(await response.json());
    let state: string | undefined;
    try {
      await t.bed.inWorkspace(workspaceA(), (ctx) =>
        ctx.db.execute(
          sql`update transactions set late_reason = 'etwas anderes' where id = ${row.id}`,
        ),
      );
    } catch (error) {
      state = sqlStateOf(error);
    }
    expect(state).toBe('BJ001');
  });

  it('two cash withdrawals at the same time cannot take the box below 0', async () => {
    const box = await createAccount(t, {
      kind: 'cash',
      name: 'Kasse parallel',
      iban: null,
      importProfile: null,
      openingBalanceCents: 1000,
    });
    const responses = await Promise.all(
      [0, 1, 2].map(() => post('/transactions', owner(), body(box.id, { amountCents: 600 }))),
    );
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409, 409]);
  });
});

describe('ignoring (nothing allocated)', () => {
  it('ignore and take back; each emits the state event', async () => {
    const line = await byReference('Reward');
    const ignored = transactionSchema.parse(
      await (await post(`/transactions/${line.id}/ignore`, owner(), OWN_TRANSFER)).json(),
    );
    expect(ignored).toMatchObject({
      state: 'ignored',
      openCents: 31,
      ignoreReason: 'own_transfer',
      ignoreNote: null,
    });
    expect((await list(`accountId=${accountId}&tab=ignored`)).items.map((i) => i.id)).toEqual([
      line.id,
    ]);
    expect((await list(`accountId=${accountId}&tab=open`)).items.map((i) => i.id)).not.toContain(
      line.id,
    );
    // Doing it twice changes nothing and logs nothing new.
    await post(`/transactions/${line.id}/ignore`, owner(), OWN_TRANSFER);

    const back = transactionSchema.parse(
      await (await post(`/transactions/${line.id}/unignore`)).json(),
    );
    expect(back).toMatchObject({ state: 'open', openCents: 31, ignoreReason: null });
    await post(`/transactions/${line.id}/unignore`);
    const events = await eventsOf(t, line.id, 'bank.transaction_state_changed');
    expect(events.map((e) => e.payload)).toEqual([
      { transactionId: line.id, state: 'ignored', openCents: 31 },
      { transactionId: line.id, state: 'open', openCents: 31 },
    ]);
  });

  it('R-EUR-05: ignoring needs a reason from the list; "other" needs a text', async () => {
    const line = await byReference('Reward');
    for (const body of [
      undefined,
      {},
      { reason: 'legacy' },
      { reason: 'whatever' },
      { reason: 'other' },
      { reason: 'other', note: '   ' },
    ]) {
      const response = await post(`/transactions/${line.id}/ignore`, owner(), body);
      expect(response.status).toBe(400);
    }
    expect(await api.getTransaction(line.id)).toMatchObject({ state: 'open', ignoreReason: null });

    const other = transactionSchema.parse(
      await (
        await post(`/transactions/${line.id}/ignore`, owner(), {
          reason: 'other',
          note: 'Kaution, kommt zurück',
        })
      ).json(),
    );
    expect(other).toMatchObject({ ignoreReason: 'other', ignoreNote: 'Kaution, kommt zurück' });
    // Ignoring again with another reason changes the reason; the text goes with "other".
    const changed = transactionSchema.parse(
      await (
        await post(`/transactions/${line.id}/ignore`, owner(), { reason: 'private', note: 'x' })
      ).json(),
    );
    expect(changed).toMatchObject({ state: 'ignored', ignoreReason: 'private', ignoreNote: null });
    const audit = JSON.stringify(await auditOf(t, 'transaction', line.id));
    expect(audit).toContain('private');
    expect(audit).not.toContain('Kaution');
    await post(`/transactions/${line.id}/unignore`);
    expect(await api.getTransaction(line.id)).toMatchObject({
      state: 'open',
      ignoreReason: null,
      ignoreNote: null,
    });
  });

  it('R-EUR-05: the ignored money in of a period is counted and summed, money out is not', async () => {
    const before = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      banking.ignoredIncomeSummary(ctx, { from: '2027-01-01', to: '2027-12-31' }),
    );
    // An account of its own, so the other lists of this file stay as they are.
    const own = (await createAccount(t, { name: 'Ignorierkonto' })).id;
    const income = await post('/transactions', owner(), {
      accountId: own,
      bookingDate: '2027-02-10',
      direction: 'in',
      amountCents: 450_00,
      counterpartyName: 'Muster Kundin GmbH',
      reference: 'Ignoriert F9',
    });
    const incomeId = transactionSchema.parse(await income.json()).id;
    const expense = await post('/transactions', owner(), {
      accountId: own,
      bookingDate: '2027-02-11',
      direction: 'out',
      amountCents: 12_00,
      counterpartyName: null,
      reference: 'Ignoriert F9 aus',
    });
    const expenseId = transactionSchema.parse(await expense.json()).id;
    await post(`/transactions/${incomeId}/ignore`, owner(), { reason: 'private' });
    await post(`/transactions/${expenseId}/ignore`, owner(), OWN_TRANSFER);
    const after = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      banking.ignoredIncomeSummary(ctx, { from: '2027-01-01', to: '2027-12-31' }),
    );
    expect(after).toEqual({ count: before.count + 1, sumCents: before.sumCents + 450_00 });
    expect(
      await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
        banking.ignoredIncomeSummary(ctx, { from: '2028-01-01', to: '2028-12-31' }),
      ),
    ).toEqual({ count: 0, sumCents: 0 });
    expect(
      await t.bed.inWorkspace(t.bed.workspaces.b, (ctx) => banking.ignoredIncomeSummary(ctx)),
    ).toEqual({ count: 0, sumCents: 0 });
  });

  it('a transaction with an allocation cannot be ignored', async () => {
    const line = await byReference('RE 1002');
    await api.setAllocationState(line.id, 5000);
    const response = await post(`/transactions/${line.id}/ignore`, owner(), OWN_TRANSFER);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe('BANK_TRANSACTION_ALLOCATED');
    await api.setAllocationState(line.id, 0);
    expect((await post(`/transactions/${line.id}/ignore`, owner(), OWN_TRANSFER)).status).toBe(409);
    await api.setAllocationState(line.id, 25_000);
  });
});

describe('public.ts', () => {
  it('getTransaction: the transaction, or null for an unknown or foreign ID', async () => {
    const line = await byReference('Abo Januar');
    expect(await api.getTransaction(line.id)).toMatchObject({
      id: line.id,
      amountCents: -1999,
    });
    expect(await api.getTransaction('018f3a4e-7c1b-7d2a-9b3c-0123456789ab')).toBeNull();
    const foreign = await t.bed.inWorkspace(t.bed.workspaces.b, (b) =>
      banking.getTransaction(b, line.id),
    );
    expect(foreign).toBeNull();
  });

  it('setAllocationState derives the state and never leaves 0 … |amount|', async () => {
    const line = await byReference('Abo Januar');
    expect(await api.setAllocationState(line.id, 999)).toMatchObject({
      state: 'partial',
      openCents: 999,
    });
    expect(await api.setAllocationState(line.id, 0)).toMatchObject({
      state: 'allocated',
      openCents: 0,
    });
    expect((await list(`accountId=${accountId}&tab=allocated`)).items.map((i) => i.id)).toEqual([
      line.id,
    ]);
    await expect(api.setAllocationState(line.id, -1)).rejects.toMatchObject({
      status: 422,
    });
    await expect(api.setAllocationState(line.id, 2000)).rejects.toMatchObject({
      status: 422,
    });
    expect(await api.setAllocationState(line.id, 1999)).toMatchObject({
      state: 'open',
      openCents: 1999,
    });
    // The database agrees with the service: its own check refuses anything else.
    const events = await eventsOf(t, line.id, 'bank.transaction_state_changed');
    expect(events.map((e) => (e.payload as { state: string }).state)).toEqual([
      'partial',
      'allocated',
      'open',
    ]);
  });

  it('setAllocationState on an unknown transaction is not found; on an ignored one it is refused', async () => {
    await expect(
      api.setAllocationState('018f3a4e-7c1b-7d2a-9b3c-0123456789ab', 0),
    ).rejects.toMatchObject({ status: 404 });
    const line = await byReference('Reward');
    await post(`/transactions/${line.id}/ignore`, owner(), OWN_TRANSFER);
    await expect(api.setAllocationState(line.id, 0)).rejects.toMatchObject({
      status: 409,
    });
    await post(`/transactions/${line.id}/unignore`);
  });

  it('listOpenTransactions: open and partial ones, newest first, by account and direction', async () => {
    const line = await byReference('RE 1002');
    await api.setAllocationState(line.id, 100);
    const open = await api.listOpenTransactions({ accountId });
    expect(open.map((o) => o.state).sort()).toEqual(['open', 'open', 'open', 'open', 'partial']);
    expect(open[0]?.bookingDate).toBe('2027-02-20');
    expect(
      (await api.listOpenTransactions({ accountId, direction: 'in' })).map((o) => o.amountCents),
    ).toEqual([31, 25_000]);
    await api.setAllocationState(line.id, 0);
    expect(await api.listOpenTransactions({ accountId })).toHaveLength(4);
    await api.setAllocationState(line.id, 25_000);
  });

  it('listOpenTransactions: by booking days (the year-end check of 4.2)', async () => {
    const january = await api.listOpenTransactions({
      accountId,
      from: '2027-01-01',
      to: '2027-01-31',
    });
    expect(january.map((line) => line.bookingDate)).toEqual([
      '2027-01-12',
      '2027-01-12',
      '2027-01-05',
    ]);
    expect(await api.listOpenTransactions({ accountId, from: '2027-02-21' })).toEqual([]);
    expect(
      (await api.listOpenTransactions({ accountId, to: '2027-02-03' })).map((l) => l.bookingDate),
    ).not.toContain('2027-02-20');
  });

  it('createManualTransaction and listPaymentAccounts', async () => {
    const created = await api.createManualTransaction({
      accountId: otherId,
      bookingDate: '2027-03-09',
      direction: 'in',
      amountCents: 4200,
      counterpartyName: 'Muster',
      reference: null,
    });
    expect(created).toMatchObject({ amountCents: 4200, type: 'other' });
    const accounts = await api.listPaymentAccounts();
    expect(accounts.map((a) => a.name)).toEqual(
      expect.arrayContaining(['Listenkonto', 'Barkasse', 'Privat bezahlt']),
    );
  });
});
