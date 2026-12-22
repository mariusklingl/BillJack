// Guards added after the security review, through the whole application: what a booking fixes,
// what the cash box refuses, and what the application's own database role cannot do to the
// records of who did what.
import { schema, uuidv7 } from '@billjack/db';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyChain } from './kernel/index.ts';
import { startFullBed, type FullBed } from './mcp/testing.ts';

let t: FullBed;
let owner: string;

beforeAll(async () => {
  t = await startFullBed();
  owner = t.bed.signIn(t.bed.users.owner, { activeWorkspaceId: t.bed.workspaces.a.id });
}, 180_000);

afterAll(async () => {
  await t?.close();
});

const inA = <T>(run: Parameters<typeof t.bed.inWorkspace<T>>[1]) =>
  t.bed.inWorkspace(t.bed.workspaces.a, run);
const run = (statement: ReturnType<typeof sql>) => inA((ctx) => ctx.db.execute(statement));

const post = (path: string, body: unknown) => t.call('POST', path, { session: owner, body });
const idOf = async (response: Response): Promise<string> =>
  ((await response.json()) as { id: string }).id;
const codeOf = async (response: Response): Promise<string> =>
  ((await response.json()) as { error: { code: string } }).error.code;

const categoryFields = (name: string, euerPosition: string) => ({
  name,
  description: null,
  group: 'other',
  allowsDirect: true,
  isRecurringDefault: false,
  defaultPrivateSharePct: 0,
  euerPosition,
});

async function cashAccountId(): Promise<string> {
  const response = await t.call('GET', '/bank/accounts', { session: owner });
  const body = (await response.json()) as { accounts: { id: string; kind: string }[] };
  const cash = body.accounts.find((account) => account.kind === 'cash');
  if (!cash) throw new Error('The cash box is missing');
  return cash.id;
}

const cashEntry = (
  accountId: string,
  bookingDate: string,
  direction: 'in' | 'out',
  cents: number,
) =>
  post('/bank/transactions', {
    accountId,
    bookingDate,
    direction,
    amountCents: cents,
    counterpartyName: null,
    reference: direction === 'in' ? 'Einlage' : 'Barausgabe',
    // Only an entry dated more than ten days back needs it (R-GOBD-08); otherwise it is ignored.
    lateReason: 'Nachgetragen',
  });

describe('R-GOBD-08: the cash box is negative on no day', () => {
  it('an entry dated back cannot push an earlier day below 0', async () => {
    const cash = await cashAccountId();
    expect((await cashEntry(cash, '2027-03-01', 'in', 10000)).status).toBe(201);
    // Dated before the deposit: on 1 February the cash box would hold −100,00 €.
    const backdated = await cashEntry(cash, '2027-02-01', 'out', 10000);
    expect(backdated.status).toBe(409);
    expect(await codeOf(backdated)).toBe('BANK_CASH_BALANCE_NEGATIVE');
    // On the day of the deposit, or after it, the same amount is fine.
    expect((await cashEntry(cash, '2027-03-01', 'out', 10000)).status).toBe(201);
  });
});

describe('R-EUR-02: a booking fixes the EÜR position of its category', () => {
  it('an unused category can move; one with a booking keeps its position', async () => {
    const created = await post('/categories', {
      ...categoryFields('Prüfkategorie', 'euer.ba.uebrige'),
      direction: 'expense',
    });
    expect(created.status).toBe(201);
    const categoryId = await idOf(created);
    const move = (name: string, position: string) =>
      t.call('PATCH', `/categories/${categoryId}`, {
        session: owner,
        body: categoryFields(name, position),
      });
    expect((await move('Prüfkategorie', 'euer.ba.werbung')).status).toBe(200);

    const cash = await cashAccountId();
    expect((await cashEntry(cash, '2027-03-02', 'in', 4200)).status).toBe(201);
    const spent = await cashEntry(cash, '2027-03-03', 'out', 4200);
    expect(spent.status).toBe(201);
    const booked = await post('/allocation/allocations/direct', {
      transactionId: await idOf(spent),
      categoryId,
    });
    expect(booked.status).toBe(201);

    const refused = await move('Prüfkategorie', 'euer.ba.uebrige');
    expect(refused.status).toBe(409);
    expect(await codeOf(refused)).toBe('CATEGORY_IN_USE');
    // Everything else about it stays editable.
    expect((await move('Prüfkategorie (umbenannt)', 'euer.ba.werbung')).status).toBe(200);
    // The database refuses it too, whoever asks.
    await expect(
      run(sql`update categories set euer_position = 'euer.ba.uebrige' where id = ${categoryId}`),
    ).rejects.toThrow();
    await expect(
      run(sql`update categories set direction = 'income' where id = ${categoryId}`),
    ).rejects.toThrow();
  });
});

describe('R-GOBD-01: the records of who did what are out of reach of the application role', () => {
  it('the head of the audit chain cannot be removed, rewound or skipped ahead', async () => {
    await t.bed.settle();
    const before = await inA((ctx) => verifyChain(ctx));
    expect(before.ok).toBe(true);
    expect(before.entries).toBeGreaterThan(0);

    await expect(run(sql`delete from audit_chain_heads`)).rejects.toThrow();
    await expect(run(sql`update audit_chain_heads set last_seq = 0`)).rejects.toThrow();
    await expect(run(sql`update audit_chain_heads set last_seq = last_seq + 5`)).rejects.toThrow();
    await expect(run(sql`truncate audit_chain_heads`)).rejects.toThrow();

    expect(await inA((ctx) => verifyChain(ctx))).toEqual(before);
  });

  it('a security event of the last 30 days cannot be deleted', async () => {
    const id = uuidv7();
    const db = t.bed.runtime.db;
    await db
      .insert(schema.securityEvents)
      .values({ id, kind: 'auth.failed', occurredAt: new Date() });
    await expect(
      db.delete(schema.securityEvents).where(eq(schema.securityEvents.id, id)),
    ).rejects.toThrow();
    await expect(db.execute(sql`truncate security_events`)).rejects.toThrow();
  });
});
