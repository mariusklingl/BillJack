// Payment accounts against a real PostgreSQL: the built-in accounts, rules of changing and
// archiving, the derived balance (R-BANK-06), access and isolation of workspaces.
import {
  createManualTransactionRequestSchema,
  paymentAccountListResponseSchema,
  paymentAccountSchema,
  type PaymentAccount,
} from '@billjack/contracts';
import { kernelEvents } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listAccounts as listAccountsOf } from './accounts.ts';
import { bankingModule } from './module.ts';
import {
  auditOf,
  bankAccountRequest,
  createAccount,
  errorOf,
  eventsOf,
  EXAMPLE_IBAN,
  importFile,
  n26File,
  OTHER_IBAN,
  startBankBed,
  type BankBed,
} from './testing.ts';

let t: BankBed;
const owner = () => t.sessions.owner;

const listAccounts = async (session = owner(), query = ''): Promise<PaymentAccount[]> => {
  const response = await t.call('GET', `/accounts${query}`, { session });
  expect(response.status).toBe(200);
  return paymentAccountListResponseSchema.parse(await response.json()).accounts;
};

const patch = (id: string, body: unknown, session = owner()) =>
  t.call('PATCH', `/accounts/${id}`, { session, body });

const manual = (
  accountId: string,
  direction: 'in' | 'out',
  amountCents: number,
  date = '2027-03-01',
) =>
  t.call('POST', '/transactions', {
    session: owner(),
    body: createManualTransactionRequestSchema.parse({
      accountId,
      bookingDate: date,
      direction,
      amountCents,
      counterpartyName: null,
      reference: null,
    }),
  });

beforeAll(async () => {
  t = await startBankBed();
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

describe('access', () => {
  const routes: [string, string, unknown?][] = [
    ['GET', '/accounts'],
    ['POST', '/accounts', bankAccountRequest()],
    ['GET', '/accounts/018f3a4e-7c1b-7d2a-9b3c-0123456789ab'],
    ['PATCH', '/accounts/018f3a4e-7c1b-7d2a-9b3c-0123456789ab', { name: 'X' }],
    ['POST', '/accounts/018f3a4e-7c1b-7d2a-9b3c-0123456789ab/archive'],
    ['POST', '/accounts/018f3a4e-7c1b-7d2a-9b3c-0123456789ab/unarchive'],
  ];

  it.each(routes)('%s %s without a session is 401', async (method, path, body) => {
    const response = await t.call(method, path, { body });
    expect(response.status).toBe(401);
  });

  it('a read-only member reads but cannot write (403)', async () => {
    expect((await t.call('GET', '/accounts', { session: t.sessions.readonly })).status).toBe(200);
    const created = await t.call('POST', '/accounts', {
      session: t.sessions.readonly,
      body: bankAccountRequest(),
    });
    expect(created.status).toBe(403);
    const account = await createAccount(t);
    for (const path of [`/accounts/${account.id}/archive`, `/accounts/${account.id}/unarchive`]) {
      expect((await t.call('POST', path, { session: t.sessions.readonly })).status).toBe(403);
    }
    expect((await patch(account.id, { name: 'Neu' }, t.sessions.readonly)).status).toBe(403);
  });

  it('an account of another workspace is 404 everywhere', async () => {
    const foreign = await createAccount(t, {}, t.sessions.ownerB);
    expect((await t.call('GET', `/accounts/${foreign.id}`, { session: owner() })).status).toBe(404);
    expect((await patch(foreign.id, { name: 'Fremd' })).status).toBe(404);
    for (const action of ['archive', 'unarchive']) {
      const response = await t.call('POST', `/accounts/${foreign.id}/${action}`, {
        session: owner(),
      });
      expect(response.status).toBe(404);
    }
    expect((await listAccounts()).map((a) => a.id)).not.toContain(foreign.id);
  });

  it('rejects an invalid body with VALIDATION_FAILED', async () => {
    const response = await t.call('POST', '/accounts', {
      session: owner(),
      body: { ...bankAccountRequest(), iban: 'DE00 0000' },
    });
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe('VALIDATION_FAILED');
    const noIban = await t.call('POST', '/accounts', {
      session: owner(),
      body: { ...bankAccountRequest(), iban: null },
    });
    expect(noIban.status).toBe(400);
  });
});

describe('the built-in accounts (BNK-01)', () => {
  it('come with the workspace (workspace.created); someone who only reads never creates them', async () => {
    const workspace = { id: uuidv7(), name: 'Frisch angelegt' };
    await t.bed.runtime.db.insert(schema.workspaces).values(workspace);
    const count = () =>
      t.bed.inWorkspace(workspace, async (ctx) => {
        const rows = await ctx.db
          .select({ id: schema.paymentAccounts.id })
          .from(schema.paymentAccounts);
        return rows.length;
      });

    // A read by the role "Lesen" changes nothing – not even the built-in accounts.
    const read = await t.bed.inWorkspace(
      workspace,
      (ctx) => listAccountsOf(ctx, { includeArchived: false }),
      'readonly',
    );
    expect(read.accounts).toEqual([]);
    expect(await count()).toBe(0);

    const handler = bankingModule.handlers?.[0];
    expect(handler?.event).toBe(kernelEvents.WorkspaceCreated);
    const envelope = {
      id: uuidv7(),
      type: 'workspace.created' as const,
      version: 1,
      workspaceId: workspace.id,
      occurredAt: new Date().toISOString(),
      actor: { kind: 'job' as const, label: 'test' },
      entity: { type: 'workspace', id: workspace.id },
      payload: { workspaceId: workspace.id },
    };
    for (let run = 0; run < 2; run += 1) {
      await t.bed.inWorkspace(workspace, (ctx) => {
        if (!handler) throw new Error('Handler missing');
        return handler.handle(ctx, envelope);
      });
    }
    expect(await count()).toBe(2);
  });

  it('exist after the first call and exactly once, even when called at the same time', async () => {
    const responses = await Promise.all(
      Array.from({ length: 6 }, () => t.call('GET', '/accounts', { session: t.sessions.ownerB })),
    );
    for (const response of responses) expect(response.status).toBe(200);
    const accounts = await listAccounts(t.sessions.ownerB);
    expect(accounts.filter((a) => a.systemKey === 'cash')).toHaveLength(1);
    expect(accounts.filter((a) => a.systemKey === 'private')).toHaveLength(1);
    expect(accounts.find((a) => a.systemKey === 'cash')).toMatchObject({
      name: 'Barkasse',
      kind: 'cash',
      iban: null,
      importProfile: null,
    });
    expect(accounts.find((a) => a.systemKey === 'private')?.name).toBe('Privat bezahlt');
    // Calling again creates nothing.
    expect(await listAccounts(t.sessions.ownerB)).toHaveLength(accounts.length);
  });

  it('cannot be archived', async () => {
    const cash = (await listAccounts()).find((a) => a.systemKey === 'cash');
    const response = await t.call('POST', `/accounts/${cash?.id}/archive`, { session: owner() });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe('BANK_ACCOUNT_NOT_ARCHIVABLE');
  });

  it('a user account cannot take the name of a built-in account', async () => {
    const response = await t.call('POST', '/accounts', {
      session: owner(),
      body: bankAccountRequest({ name: 'barkasse' }),
    });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe('BANK_ACCOUNT_NAME_TAKEN');
  });
});

describe('create and change', () => {
  it('creates a bank account; event and audit entry exist, the IBAN is in neither', async () => {
    const account = await createAccount(t, {
      name: 'Hauptkonto',
      openingBalanceCents: 150_000,
      openingDate: '2026-12-31',
    });
    expect(account).toMatchObject({
      kind: 'bank',
      iban: EXAMPLE_IBAN.replaceAll(' ', ''),
      importProfile: 'n26_csv',
      balanceCents: 150_000,
      transactionCount: 0,
      openCount: 0,
      lastImportAt: null,
      bankBalanceDifferenceCents: null,
      archivedAt: null,
    });
    const events = await eventsOf(t, account.id, 'bank.account_created');
    expect(events).toHaveLength(1);
    const audit = await auditOf(t, 'payment_account', account.id);
    expect(audit.map((entry) => entry.action)).toEqual(['bank.account_created']);
    expect(JSON.stringify([events, audit])).not.toContain('DE89');
  });

  it('the name is unique per workspace, regardless of case', async () => {
    await createAccount(t, { name: 'Zweitkonto' });
    const response = await t.call('POST', '/accounts', {
      session: owner(),
      body: bankAccountRequest({ name: 'ZWEITKONTO' }),
    });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe('BANK_ACCOUNT_NAME_TAKEN');
    // Another workspace may use the name.
    await createAccount(t, { name: 'Zweitkonto' }, t.sessions.ownerB);
  });

  it('a cash box has neither IBAN nor profile', async () => {
    const response = await t.call('POST', '/accounts', {
      session: owner(),
      body: bankAccountRequest({ kind: 'cash', name: 'Handkasse' }),
    });
    expect(response.status).toBe(400);
    const ok = await createAccount(t, {
      kind: 'cash',
      name: 'Handkasse',
      iban: null,
      importProfile: null,
    });
    expect(ok.kind).toBe('cash');
  });

  it('changes name and balances, logs the fields but not the IBAN', async () => {
    const account = await createAccount(t, { name: 'Änderungskonto' });
    const response = await patch(account.id, {
      name: 'Umbenannt',
      iban: OTHER_IBAN,
      openingBalanceCents: 5000,
    });
    expect(response.status).toBe(200);
    const changed = paymentAccountSchema.parse(await response.json());
    expect(changed).toMatchObject({
      name: 'Umbenannt',
      iban: OTHER_IBAN.replaceAll(' ', ''),
      balanceCents: 5000,
    });
    const events = await eventsOf(t, account.id, 'bank.account_updated');
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toEqual({
      accountId: account.id,
      fields: ['name', 'iban', 'openingBalanceCents'],
    });
    const audit = await auditOf(t, 'payment_account', account.id);
    const serialized = JSON.stringify([events, audit]);
    expect(serialized).not.toContain('DE02');
    expect(serialized).not.toContain('DE89');
    // Nothing changed → nothing logged.
    await patch(account.id, { name: 'Umbenannt' });
    expect(await eventsOf(t, account.id, 'bank.account_updated')).toHaveLength(1);
  });

  it('the IBAN is locked as soon as the account has transactions', async () => {
    const account = await createAccount(t, { name: 'Gesperrtes Konto' });
    await importFile(t, account.id, n26File({ date: '2027-02-01', amount: '-10.00' }));
    const response = await patch(account.id, { iban: OTHER_IBAN });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe('BANK_ACCOUNT_IBAN_LOCKED');
    // The same IBAN again, or any other field, is fine.
    expect((await patch(account.id, { iban: EXAMPLE_IBAN })).status).toBe(200);
    expect((await patch(account.id, { name: 'Gesperrtes Konto 2' })).status).toBe(200);
  });

  it('a bank account keeps its IBAN and profile; bank balance and date go together', async () => {
    const account = await createAccount(t, { name: 'Pflichtfelder' });
    expect((await patch(account.id, { iban: null })).status).toBe(400);
    expect((await patch(account.id, { importProfile: null })).status).toBe(400);
    expect((await patch(account.id, { bankBalanceCents: 100 })).status).toBe(400);
    expect(
      (await patch(account.id, { bankBalanceCents: 100, bankBalanceDate: '2027-03-01' })).status,
    ).toBe(200);
  });
});

describe('R-BANK-06: balance and "Saldo laut Bank"', () => {
  it('balance = opening balance + all transactions; a difference is derived, 0 is not a warning', async () => {
    const account = await createAccount(t, {
      name: 'Saldokonto',
      openingBalanceCents: 100_000,
      openingDate: '2026-12-31',
    });
    await importFile(
      t,
      account.id,
      n26File(
        { date: '2027-01-10', amount: '-107.1' },
        { date: '2027-01-20', amount: '250.00' },
        { date: '2027-02-15', amount: '-0.31' },
      ),
    );
    const afterImport = (await listAccounts()).find((a) => a.id === account.id);
    // 1000,00 − 107,10 + 250,00 − 0,31
    expect(afterImport).toMatchObject({
      balanceCents: 100_000 - 10_710 + 25_000 - 31,
      transactionCount: 3,
      openCount: 3,
    });
    expect(afterImport?.lastImportAt).not.toBeNull();

    // The bank says what we calculate up to 2027-01-31: no difference.
    const equal = paymentAccountSchema.parse(
      await (
        await patch(account.id, {
          bankBalanceCents: 100_000 - 10_710 + 25_000,
          bankBalanceDate: '2027-01-31',
        })
      ).json(),
    );
    expect(equal.bankBalanceDifferenceCents).toBe(0);

    // The bank says 10 € more: difference +10 €.
    const off = paymentAccountSchema.parse(
      await (
        await patch(account.id, {
          bankBalanceCents: 100_000 - 10_710 + 25_000 + 1000,
          bankBalanceDate: '2027-01-31',
        })
      ).json(),
    );
    expect(off.bankBalanceDifferenceCents).toBe(1000);
  });

  it('the total is the sum of the listed balances', async () => {
    const response = await t.call('GET', '/accounts', { session: owner() });
    const body = paymentAccountListResponseSchema.parse(await response.json());
    expect(body.totalBalanceCents).toBe(body.accounts.reduce((sum, a) => sum + a.balanceCents, 0));
  });
});

describe('cash box and archiving', () => {
  it('the cash box never goes below 0', async () => {
    const cash = await createAccount(t, {
      kind: 'cash',
      name: 'Kasse Test',
      iban: null,
      importProfile: null,
      openingBalanceCents: 5000,
    });
    expect((await manual(cash.id, 'out', 5001)).status).toBe(409);
    const refused = await manual(cash.id, 'out', 6000);
    expect((await errorOf(refused)).code).toBe('BANK_CASH_BALANCE_NEGATIVE');
    expect((await manual(cash.id, 'out', 5000)).status).toBe(201); // exactly 0
    expect((await manual(cash.id, 'out', 1)).status).toBe(409);
    expect((await manual(cash.id, 'in', 700)).status).toBe(201);
    // The opening balance cannot be lowered into the negative either.
    const lowered = await patch(cash.id, { openingBalanceCents: -1000 });
    expect(lowered.status).toBe(409);
  });

  it('an account with open transactions cannot be archived; one without can, and comes back', async () => {
    const busy = await createAccount(t, { name: 'Voll' });
    await importFile(t, busy.id, n26File({ date: '2027-02-01', amount: '-10.00' }));
    const refused = await t.call('POST', `/accounts/${busy.id}/archive`, { session: owner() });
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).code).toBe('BANK_ACCOUNT_NOT_ARCHIVABLE');

    const empty = await createAccount(t, { name: 'Leer' });
    const archived = paymentAccountSchema.parse(
      await (await t.call('POST', `/accounts/${empty.id}/archive`, { session: owner() })).json(),
    );
    expect(archived.archivedAt).not.toBeNull();
    expect((await listAccounts()).map((a) => a.id)).not.toContain(empty.id);
    expect((await listAccounts(owner(), '?archived=include')).map((a) => a.id)).toContain(empty.id);
    expect((await patch(empty.id, { name: 'Anders' })).status).toBe(409);

    const restored = paymentAccountSchema.parse(
      await (await t.call('POST', `/accounts/${empty.id}/unarchive`, { session: owner() })).json(),
    );
    expect(restored.archivedAt).toBeNull();
    expect((await eventsOf(t, empty.id)).map((e) => e.type)).toEqual([
      'bank.account_created',
      'bank.account_archived',
      'bank.account_unarchived',
    ]);
  });
});
