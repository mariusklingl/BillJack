// The statement coverage against a real PostgreSQL (R-BANK-07): which days the
// imports of an account cover, gaps and stale imports, the confirmation "no movements" and its
// withdrawal, the worklist entries, the hint of the year-end check, access and isolation of
// workspaces. The testbed's clock stands at 2027-03-05. All data is invented.
import {
  coverageConfirmationSchema,
  coverageResponseSchema,
  type AccountCoverage,
  type CoverageConfirmation,
  type PaymentAccount,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { yearEndSummary } from '../reports/public.ts';
import { yearEndHintCount } from './coverage.ts';
import { coverageItemSource } from './work-items.ts';
import {
  auditOf,
  CAMT_IBAN,
  camtFile,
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
const owner = () => t.sessions.owner;

beforeAll(async () => {
  t = await startBankBed();
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

/** A bank account that reads camt.053 statements – the period of a statement is its coverage. */
const camtAccount = (name?: string): Promise<PaymentAccount> =>
  createAccount(t, { iban: CAMT_IBAN, importProfile: 'camt053', ...(name ? { name } : {}) });

/** Takes over a statement without movements for the given days. */
const importPeriod = (accountId: string, from: string, to: string) =>
  importFile(t, accountId, camtFile({ from, to, entries: [] }));

async function coverageOf(accountId: string, session = owner()): Promise<AccountCoverage> {
  const response = await t.call('GET', `/coverage?accountId=${accountId}`, { session });
  expect(response.status).toBe(200);
  const body = coverageResponseSchema.parse(await response.json());
  const [account] = body.accounts;
  if (!account || body.accounts.length !== 1) throw new Error('expected one account');
  return account;
}

const confirm = (accountId: string, from: string, to: string, session = owner()) =>
  t.call('POST', '/coverage/confirmations', { session, body: { accountId, from, to } });

async function confirmed(
  accountId: string,
  from: string,
  to: string,
): Promise<CoverageConfirmation> {
  const response = await confirm(accountId, from, to);
  expect(response.status).toBe(201);
  return coverageConfirmationSchema.parse(await response.json());
}

const withdraw = (id: string, session = owner()) =>
  t.call('POST', `/coverage/confirmations/${id}/withdraw`, { session });

const MISSING = '018f3a4e-7c1b-7d2a-9b3c-0123456789ab';

/** The worklist entries of the coverage source for one account. */
async function itemsOf(accountId: string) {
  const items = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => coverageItemSource.load(ctx));
  return items.filter((item) => item.key.includes(accountId));
}

async function setThresholds(values: { coverageGapDays: number; staleImportDays: number }) {
  await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
    ctx.db
      .insert(schema.companyProfile)
      .values({ workspaceId: ctx.workspaceId, ...values })
      .onConflictDoUpdate({ target: schema.companyProfile.workspaceId, set: values }),
  );
}

describe('R-BANK-07: what the imports cover', () => {
  it('merges overlapping and adjacent statements and finds the gap between the rest', async () => {
    const account = await camtAccount('Abdeckung Lücke');
    await importPeriod(account.id, '2026-01-01', '2026-01-31');
    await importPeriod(account.id, '2026-02-01', '2026-02-28');
    await importPeriod(account.id, '2026-02-20', '2026-03-31');
    await importPeriod(account.id, '2026-05-01', '2026-05-31');
    const coverage = await coverageOf(account.id);
    expect(coverage).toMatchObject({
      accountId: account.id,
      hasImports: true,
      covered: [
        { from: '2026-01-01', to: '2026-03-31' },
        { from: '2026-05-01', to: '2026-05-31' },
      ],
      gaps: [{ from: '2026-04-01', to: '2026-04-30', days: 30 }],
      lastCoveredDay: '2026-05-31',
      stale: true,
    });
    expect(coverage.confirmed).toEqual([]);
  });

  it('R-BANK-07: a CSV covers the first to the last booking day of the file', async () => {
    const account = await createAccount(t, { name: 'Abdeckung CSV' });
    await importFile(
      t,
      account.id,
      n26File(
        { date: '2027-01-04', amount: '-10.00' },
        { date: '2027-01-20', amount: '-5.00', reference: 'zwei' },
        { date: '2027-02-27', amount: '-2.50', reference: 'drei' },
      ),
    );
    const coverage = await coverageOf(account.id);
    expect(coverage.covered).toEqual([{ from: '2027-01-04', to: '2027-02-27' }]);
    expect(coverage.gaps).toEqual([]);
    // 2027-03-05 is 6 days after 2027-02-27: not stale at 14 days.
    expect(coverage).toMatchObject({ daysSinceLastCovered: 6, stale: false });
  });

  it('R-BANK-07: a camt.053 file with the statements of January and March leaves February as a gap', async () => {
    const account = await camtAccount('Abdeckung Mehrfachauszug');
    const statementOf = (xml: string, id: string): string =>
      (/<Stmt>[\s\S]*<\/Stmt>/u.exec(xml)?.[0] ?? '').replace('BJ-TEST-1', id);
    const january = camtFile({ from: '2027-01-01', to: '2027-01-31', entries: [] });
    const march = camtFile({ from: '2027-03-01', to: '2027-03-03', entries: [] });
    const both = january.replace(
      /<Stmt>[\s\S]*<\/Stmt>/u,
      `${statementOf(january, 'BJ-TEST-JAN')}${statementOf(march, 'BJ-TEST-MAR')}`,
    );
    await importFile(t, account.id, both);
    const coverage = await coverageOf(account.id);
    expect(coverage.covered).toEqual([
      { from: '2027-01-01', to: '2027-01-31' },
      { from: '2027-03-01', to: '2027-03-03' },
    ]);
    expect(coverage.gaps).toEqual([{ from: '2027-02-01', to: '2027-02-28', days: 28 }]);
    expect((await itemsOf(account.id)).map((item) => item.kind)).toContain('bank_coverage_gap');
  });

  it('R-BANK-01/R-BANK-07: an import that skipped an unreadable line is named as incomplete', async () => {
    const account = await createAccount(t, { name: 'Abdeckung mit Fehlzeile' });
    const imported = await importFile(
      t,
      account.id,
      n26File(
        { date: '2027-02-01', amount: '-10.00' },
        { date: '2027-02-10', amount: '-12.00', originalAmount: '1.234', originalCurrency: 'KWD' },
        { date: '2027-02-27', amount: '-2.50', reference: 'drei' },
      ),
    );
    expect(imported.rowsInvalid).toBe(1);
    const coverage = await coverageOf(account.id);
    expect(coverage.covered).toEqual([{ from: '2027-02-01', to: '2027-02-27' }]);
    expect(coverage.incomplete).toEqual([
      { importId: imported.id, from: '2027-02-01', to: '2027-02-27', rowsInvalid: 1 },
    ]);
    const [item] = (await itemsOf(account.id)).filter((entry) => entry.key.includes('incomplete'));
    expect(item).toMatchObject({
      kind: 'bank_coverage_gap',
      severity: 'warning',
      title: 'Konto „Abdeckung mit Fehlzeile“: Import 01.02.–27.02.2027 unvollständig',
      detail: 'Eine Zeile konnte nicht gelesen werden und fehlt.',
    });
    expect(
      await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => yearEndHintCount(ctx, 2027)),
    ).toBeGreaterThan(0);
  });

  it('R-BANK-07: the last covered day 15 days back is stale, 14 is not (threshold 14)', async () => {
    const fresh = await camtAccount('Abdeckung 14');
    await importPeriod(fresh.id, '2027-01-01', '2027-02-19');
    expect(await coverageOf(fresh.id)).toMatchObject({ daysSinceLastCovered: 14, stale: false });
    const old = await camtAccount('Abdeckung 15');
    await importPeriod(old.id, '2027-01-01', '2027-02-18');
    expect(await coverageOf(old.id)).toMatchObject({ daysSinceLastCovered: 15, stale: true });
  });

  it('R-BANK-07: an account without an import has no gaps and says so', async () => {
    const account = await camtAccount('Abdeckung leer');
    expect(await coverageOf(account.id)).toMatchObject({
      hasImports: false,
      covered: [],
      gaps: [],
      lastCoveredDay: null,
      daysSinceLastCovered: null,
      stale: false,
    });
  });

  it('R-BANK-07: the thresholds are the settings of the workspace', async () => {
    const account = await camtAccount('Abdeckung Schwelle');
    await importPeriod(account.id, '2026-01-01', '2026-01-31');
    await importPeriod(account.id, '2026-02-12', '2026-02-28');
    // 11 missing days: a gap at 10, none at 11.
    expect((await coverageOf(account.id)).gaps).toHaveLength(1);
    await setThresholds({ coverageGapDays: 11, staleImportDays: 14 });
    try {
      expect((await coverageOf(account.id)).gaps).toEqual([]);
      const body = coverageResponseSchema.parse(
        await (
          await t.call('GET', `/coverage?accountId=${account.id}`, { session: owner() })
        ).json(),
      );
      expect(body).toMatchObject({ gapDays: 11, staleImportDays: 14, today: '2027-03-05' });
    } finally {
      await setThresholds({ coverageGapDays: 10, staleImportDays: 14 });
    }
  });

  it('R-BANK-07: cash box, „Privat bezahlt“ and archived accounts are left out', async () => {
    const archived = await camtAccount('Abdeckung archiviert');
    await importPeriod(archived.id, '2026-01-01', '2026-01-31');
    expect(
      (await t.call('POST', `/accounts/${archived.id}/archive`, { session: owner() })).status,
    ).toBe(200);
    const body = coverageResponseSchema.parse(
      await (await t.call('GET', '/coverage', { session: owner() })).json(),
    );
    const ids = body.accounts.map((entry) => entry.accountId);
    expect(ids).not.toContain(archived.id);
    const list = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db.select().from(schema.paymentAccounts),
    );
    const others = list.filter((account) => account.kind !== 'bank').map((account) => account.id);
    expect(others.length).toBeGreaterThan(0);
    for (const id of others) expect(ids).not.toContain(id);
    expect(
      (await t.call('GET', `/coverage?accountId=${others[0]}`, { session: owner() })).status,
    ).toBe(404);
    expect(
      (await t.call('GET', `/coverage?accountId=${archived.id}`, { session: owner() })).status,
    ).toBe(404);
  });

  it('a read creates nothing – not even the built-in accounts of a fresh workspace', async () => {
    const countAccounts = () =>
      t.bed.inWorkspace(t.bed.workspaces.b, async (ctx) => {
        const [row] = await ctx.db
          .select({ count: sql<number>`count(*)::int` })
          .from(schema.paymentAccounts);
        return row?.count ?? 0;
      });
    const before = await countAccounts();
    const response = await t.call('GET', '/coverage', { session: t.sessions.ownerB });
    expect(response.status).toBe(200);
    expect(coverageResponseSchema.parse(await response.json()).accounts).toEqual([]);
    await t.bed.inWorkspace(t.bed.workspaces.b, (ctx) => coverageItemSource.load(ctx));
    expect(await countAccounts()).toBe(before);
  });
});

describe('R-BANK-07: confirming "no movements"', () => {
  it('stores the confirmation, closes the gap, emits an event with ids only and writes an audit entry', async () => {
    const account = await camtAccount('Bestätigung Konto');
    await importPeriod(account.id, '2026-01-01', '2026-01-31');
    await importPeriod(account.id, '2026-03-01', '2026-03-31');
    expect((await coverageOf(account.id)).gaps).toHaveLength(1);

    const row = await confirmed(account.id, '2026-02-01', '2026-02-28');
    expect(row).toMatchObject({
      accountId: account.id,
      from: '2026-02-01',
      to: '2026-02-28',
      kind: 'confirmed',
      withdrawsId: null,
    });
    const coverage = await coverageOf(account.id);
    expect(coverage.gaps).toEqual([]);
    expect(coverage.confirmed).toEqual([
      { id: row.id, from: '2026-02-01', to: '2026-02-28', createdAt: row.createdAt },
    ]);

    const events = await eventsOf(t, account.id, 'bank.coverage_confirmed');
    expect(events.map((event) => event.payload)).toEqual([
      { confirmationId: row.id, accountId: account.id, from: '2026-02-01', to: '2026-02-28' },
    ]);
    expect(JSON.stringify(events.map((event) => event.payload))).not.toContain('Bestätigung Konto');
    const audit = await auditOf(t, 'payment_account', account.id);
    expect(audit.some((entry) => entry.summary.includes('01.02.2026–28.02.2026'))).toBe(true);
  });

  it('a partial confirmation leaves the rest of the gap', async () => {
    const account = await camtAccount('Bestätigung teilweise');
    await importPeriod(account.id, '2026-01-01', '2026-01-31');
    await importPeriod(account.id, '2026-03-01', '2026-03-31');
    await confirmed(account.id, '2026-02-01', '2026-02-10');
    expect((await coverageOf(account.id)).gaps).toEqual([
      { from: '2026-02-11', to: '2026-02-28', days: 18 },
    ]);
  });

  it('taking it back is a row of its own: the gap returns, the confirmed row stays', async () => {
    const account = await camtAccount('Bestätigung zurück');
    await importPeriod(account.id, '2026-01-01', '2026-01-31');
    await importPeriod(account.id, '2026-03-01', '2026-03-31');
    const first = await confirmed(account.id, '2026-02-01', '2026-02-28');
    const response = await withdraw(first.id);
    expect(response.status).toBe(201);
    const taken = coverageConfirmationSchema.parse(await response.json());
    expect(taken).toMatchObject({
      accountId: account.id,
      from: '2026-02-01',
      to: '2026-02-28',
      kind: 'withdrawn',
      withdrawsId: first.id,
    });
    const coverage = await coverageOf(account.id);
    expect(coverage.gaps).toHaveLength(1);
    expect(coverage.confirmed).toEqual([]);

    const rows = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db
        .select()
        .from(schema.bankCoverageConfirmations)
        .where(eq(schema.bankCoverageConfirmations.accountId, account.id)),
    );
    expect(rows.map((row) => row.kind).toSorted()).toEqual(['confirmed', 'withdrawn']);

    const events = await eventsOf(t, account.id, 'bank.coverage_withdrawn');
    expect(events.map((event) => event.payload)).toEqual([
      {
        confirmationId: taken.id,
        withdrawsId: first.id,
        accountId: account.id,
        from: '2026-02-01',
        to: '2026-02-28',
      },
    ]);

    // Confirming the same days again is a new confirmation and is in force.
    const again = await confirmed(account.id, '2026-02-01', '2026-02-28');
    expect((await coverageOf(account.id)).confirmed.map((range) => range.id)).toEqual([again.id]);
  });

  it('a confirmation is taken back once; a withdrawal cannot be taken back; unknown ids are 404', async () => {
    const account = await camtAccount('Bestätigung einmal');
    const first = await confirmed(account.id, '2026-02-01', '2026-02-05');
    const taken = coverageConfirmationSchema.parse(await (await withdraw(first.id)).json());
    const second = await withdraw(first.id);
    expect(second.status).toBe(409);
    expect(await errorOf(second)).toMatchObject({ code: 'BANK_COVERAGE_ALREADY_WITHDRAWN' });
    const ofTaken = await withdraw(taken.id);
    expect(ofTaken.status).toBe(409);
    expect(await errorOf(ofTaken)).toMatchObject({ code: 'BANK_COVERAGE_NOT_CONFIRMATION' });
    expect((await withdraw(MISSING)).status).toBe(404);
  });

  it('two withdrawals at once: one takes it back, the other gets 409', async () => {
    const account = await camtAccount('Bestätigung gleichzeitig');
    const first = await confirmed(account.id, '2026-02-01', '2026-02-05');
    const responses = await Promise.all([withdraw(first.id), withdraw(first.id)]);
    expect(responses.map((response) => response.status).toSorted()).toEqual([201, 409]);
    const rows = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db
        .select()
        .from(schema.bankCoverageConfirmations)
        .where(eq(schema.bankCoverageConfirmations.accountId, account.id)),
    );
    expect(rows).toHaveLength(2);
  });

  it('refuses "no movements" for days that have movements', async () => {
    const account = await createAccount(t, { name: 'Bestätigung Bewegung' });
    await importFile(t, account.id, n26File({ date: '2027-01-10', amount: '-10.00' }));
    const refused = await confirm(account.id, '2027-01-01', '2027-01-31');
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toMatchObject({ code: 'BANK_COVERAGE_HAS_MOVEMENTS' });
    // Around the movement it is fine.
    expect((await confirm(account.id, '2027-01-11', '2027-01-31')).status).toBe(201);
    expect((await confirm(account.id, '2027-01-01', '2027-01-09')).status).toBe(201);
  });

  it('validates the stretch: start before end, at most 366 days, not in the future, real dates', async () => {
    const account = await camtAccount('Bestätigung Eingabe');
    for (const body of [
      { accountId: account.id, from: '2026-02-10', to: '2026-02-01' },
      { accountId: account.id, from: '2025-01-01', to: '2026-01-02' },
      { accountId: account.id, from: '2026-02-30', to: '2026-03-01' },
      { accountId: account.id, from: '2026-02-01' },
      { accountId: 'no-id', from: '2026-02-01', to: '2026-02-02' },
    ]) {
      const response = await t.call('POST', '/coverage/confirmations', { session: owner(), body });
      expect(response.status, JSON.stringify(body)).toBe(400);
    }
    const future = await confirm(account.id, '2027-03-01', '2027-03-06');
    expect(future.status).toBe(400);
    expect(await errorOf(future)).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect((await confirm(account.id, '2027-03-01', '2027-03-05')).status).toBe(201);
  });

  it('refuses the cash box and an archived account', async () => {
    const cash = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db.select().from(schema.paymentAccounts),
    );
    const cashAccount = cash.find((row) => row.kind === 'cash');
    expect(cashAccount).toBeDefined();
    const noBank = await confirm(cashAccount?.id ?? MISSING, '2026-02-01', '2026-02-05');
    expect(noBank.status).toBe(409);
    expect(await errorOf(noBank)).toMatchObject({ code: 'BANK_ACCOUNT_NOT_IMPORTABLE' });

    const archived = await camtAccount('Bestätigung archiviert');
    await t.call('POST', `/accounts/${archived.id}/archive`, { session: owner() });
    const refused = await confirm(archived.id, '2026-02-01', '2026-02-05');
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toMatchObject({ code: 'BANK_ACCOUNT_ARCHIVED' });
  });

  it('R-BANK-05: a confirmation is never changed or deleted, not even through the app role', async () => {
    const account = await camtAccount('Bestätigung gesperrt');
    const row = await confirmed(account.id, '2026-02-01', '2026-02-05');
    const update = t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db
        .update(schema.bankCoverageConfirmations)
        .set({ toDate: '2026-02-28' })
        .where(eq(schema.bankCoverageConfirmations.id, row.id)),
    );
    await expect(update).rejects.toSatisfy((error: unknown) => sqlStateOf(error) === '42501');
    const remove = t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db
        .delete(schema.bankCoverageConfirmations)
        .where(eq(schema.bankCoverageConfirmations.id, row.id)),
    );
    await expect(remove).rejects.toSatisfy((error: unknown) => sqlStateOf(error) === '42501');
  });
});

describe('access and isolation of the coverage routes', () => {
  it('without a session: 401', async () => {
    expect((await t.call('GET', '/coverage')).status).toBe(401);
    expect(
      (
        await t.call('POST', '/coverage/confirmations', {
          body: { accountId: MISSING, from: '2026-02-01', to: '2026-02-02' },
        })
      ).status,
    ).toBe(401);
    expect((await t.call('POST', `/coverage/confirmations/${MISSING}/withdraw`)).status).toBe(401);
  });

  it('a read-only member reads but cannot confirm or withdraw (403); a member may', async () => {
    const account = await camtAccount('Zugriff Konto');
    expect((await t.call('GET', '/coverage', { session: t.sessions.readonly })).status).toBe(200);
    expect(
      (await confirm(account.id, '2026-02-01', '2026-02-05', t.sessions.readonly)).status,
    ).toBe(403);
    const row = await confirmed(account.id, '2026-02-01', '2026-02-05');
    expect((await withdraw(row.id, t.sessions.readonly)).status).toBe(403);
    expect((await withdraw(row.id, t.sessions.member)).status).toBe(201);
  });

  it('another workspace sees nothing and reaches nothing (404)', async () => {
    const account = await camtAccount('Zugriff fremd');
    await importPeriod(account.id, '2026-01-01', '2026-01-31');
    const row = await confirmed(account.id, '2026-02-01', '2026-02-05');
    const foreign = coverageResponseSchema.parse(
      await (await t.call('GET', '/coverage', { session: t.sessions.ownerB })).json(),
    );
    expect(foreign.accounts.map((entry) => entry.accountId)).not.toContain(account.id);
    expect(
      (await t.call('GET', `/coverage?accountId=${account.id}`, { session: t.sessions.ownerB }))
        .status,
    ).toBe(404);
    expect((await confirm(account.id, '2026-03-01', '2026-03-02', t.sessions.ownerB)).status).toBe(
      404,
    );
    expect((await withdraw(row.id, t.sessions.ownerB)).status).toBe(404);
  });

  it('answers an unknown query parameter value with 400', async () => {
    expect((await t.call('GET', '/coverage?accountId=nope', { session: owner() })).status).toBe(
      400,
    );
  });
});

describe('R-BANK-07: the worklist', () => {
  it('names a gap, withdraws the entry when it is confirmed and brings it back when it is taken back', async () => {
    const account = await camtAccount('Liste Lücke');
    await importPeriod(account.id, '2027-01-01', '2027-01-31');
    await importPeriod(account.id, '2027-02-20', '2027-03-03');
    // 01.02.–19.02. is missing: 19 days.
    const gap = (await itemsOf(account.id)).find((item) => item.kind === 'bank_coverage_gap');
    expect(gap).toMatchObject({
      key: `bank.coverage:gap:${account.id}:2027-02-01`,
      severity: 'warning',
      title: 'Konto „Liste Lücke“: Auszug 01.02.–19.02.2027 fehlt möglicherweise',
      detail: '19 Tage ohne Kontoauszug',
      href: `/bank/imports?account=${account.id}`,
    });

    const row = await confirmed(account.id, '2027-02-01', '2027-02-19');
    expect((await itemsOf(account.id)).filter((item) => item.kind === 'bank_coverage_gap')).toEqual(
      [],
    );
    await withdraw(row.id);
    expect(
      (await itemsOf(account.id)).filter((item) => item.kind === 'bank_coverage_gap'),
    ).toHaveLength(1);
  });

  it('names a stale import: info from the threshold, warning from twice the threshold', async () => {
    const info = await camtAccount('Liste veraltet');
    await importPeriod(info.id, '2027-01-01', '2027-02-10');
    const [infoItem] = (await itemsOf(info.id)).filter(
      (item) => item.kind === 'bank_coverage_stale',
    );
    expect(infoItem).toMatchObject({
      key: `bank.coverage:stale:${info.id}`,
      severity: 'info',
      title: 'Konto „Liste veraltet“: Letzter Import vor 23 Tagen',
      href: `/bank/imports?account=${info.id}`,
    });
    const warning = await camtAccount('Liste sehr alt');
    await importPeriod(warning.id, '2027-01-01', '2027-01-31');
    const [warnItem] = (await itemsOf(warning.id)).filter(
      (item) => item.kind === 'bank_coverage_stale',
    );
    expect(warnItem).toMatchObject({
      severity: 'warning',
      title: expect.stringContaining('33 Tagen') as unknown,
    });
    const fresh = await camtAccount('Liste frisch');
    await importPeriod(fresh.id, '2027-01-01', '2027-03-04');
    expect(await itemsOf(fresh.id)).toEqual([]);
  });

  it('says once that a bank account has no statement yet – no gaps', async () => {
    const account = await camtAccount('Liste leer');
    expect(await itemsOf(account.id)).toEqual([
      {
        key: `bank.coverage:none:${account.id}`,
        kind: 'bank_coverage_none',
        severity: 'info',
        title: 'Konto „Liste leer“: Noch kein Kontoauszug importiert',
        href: `/bank/imports?account=${account.id}`,
      },
    ]);
  });

  it('R-BANK-06: a "Saldo laut Bank" that does not match is on the list too', async () => {
    const account = await createAccount(t, {
      name: 'Liste Saldo',
      bankBalanceCents: 500_00,
      bankBalanceDate: '2027-03-01',
    });
    await importFile(
      t,
      account.id,
      n26File(
        { date: '2027-02-20', amount: '-10.00' },
        { date: '2027-03-01', amount: '100.00', reference: 'zwei' },
      ),
    );
    const balance = (await itemsOf(account.id)).find(
      (item) => item.kind === 'bank_balance_deviation',
    );
    expect(balance).toMatchObject({
      key: `bank.coverage:balance:${account.id}`,
      severity: 'warning',
      title: 'Konto „Liste Saldo“: Saldo laut Bank weicht ab',
      detail: expect.stringContaining('410,00') as unknown,
    });
  });

  it('shows at most ten gaps of an account and folds the rest into one entry', async () => {
    const account = await camtAccount('Liste viele');
    // Twelve statements of one week with three weeks missing between them: eleven gaps.
    let from = new Date(Date.UTC(2025, 0, 1));
    for (let index = 0; index < 12; index += 1) {
      const to = new Date(from.getTime() + 6 * 86_400_000);
      await importPeriod(
        account.id,
        from.toISOString().slice(0, 10),
        to.toISOString().slice(0, 10),
      );
      from = new Date(to.getTime() + 22 * 86_400_000);
    }
    const items = (await itemsOf(account.id)).filter((item) => item.kind === 'bank_coverage_gap');
    expect(items).toHaveLength(11);
    expect(items.at(-1)).toMatchObject({
      key: `bank.coverage:gap-more:${account.id}`,
      count: 1,
      title: 'Konto „Liste viele“: 1 weitere Lücken in den Kontoauszügen',
    });
  });
});

describe('R-BANK-07: the hint of the year-end check', () => {
  it('counts a gap of the year and a missing end as a hint; confirming clears them; never a blocker', async () => {
    const account = await camtAccount('Jahresabschluss Konto');
    await importPeriod(account.id, '2025-01-01', '2025-03-31');
    await importPeriod(account.id, '2025-06-01', '2025-11-20');
    const count = () => t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => yearEndHintCount(ctx, 2025));
    const open = await count();
    // This account has the gap 01.04.–31.05. and the missing end 21.11.–31.12.; other accounts of
    // the shared workspace may add their own.
    expect(open).toBeGreaterThanOrEqual(2);
    const summary = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => yearEndSummary(ctx, 2025));
    expect(summary.openHints).toContain('bank_coverage');
    expect(summary.openBlockers).not.toContain('bank_coverage');

    await confirmed(account.id, '2025-04-01', '2025-05-31');
    await confirmed(account.id, '2025-11-21', '2025-12-31');
    expect(await count()).toBe(open - 2);
  });
});
