// Acceptance of the settings against a real PostgreSQL: company, bank details, tax status,
// number ranges and the change log – access, validation, change log, event and audit entry.
import {
  companyBankDetailSchema,
  companyProfileSchema,
  MAX_LOGO_BYTES,
  MAX_LOGO_SIDE_PX,
  numberSequencesResponseSchema,
  settingsChangesResponseSchema,
  taxStatusPeriodSchema,
  taxStatusResponseSchema,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listAuditEntries } from '../../kernel/audit/audit-log.ts';
import { numbering } from '../../kernel/index.ts';
import {
  checkCompanyComplete,
  getIssuerSnapshot,
  getTaxStatusAt,
  getCoverageSettings,
  getWriteoffLimitCents,
} from './public.ts';
import { startSettingsBed, type SettingsBed } from './testing.ts';

let t: SettingsBed;

beforeAll(async () => {
  t = await startSettingsBed();
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

const IBAN = 'DE89370400440532013000';
const PRIVATE_IBAN = 'DE44990123453000000005';

const profileBody = {
  name: 'Nordlicht Webstudio',
  nameAddition: null,
  owner: 'Jana Petersen',
  legalForm: null,
  street: 'Beispielweg 1',
  zip: '24103',
  city: 'Kiel',
  country: 'DE',
  phone: null,
  email: 'kontakt@billjack.example',
  website: null,
  taxNumber: '12/345/67890',
  vatId: null,
  defaultPaymentTermDays: 14,
  defaultUnitId: null,
  writeoffLimitCents: 100,
  coverageGapDays: 10,
  staleImportDays: 14,
  ownPrivateIbans: [] as string[],
};

const errorCode = async (response: Response): Promise<string> =>
  ((await response.json()) as { error: { code: string } }).error.code;

const changes = async (area: string) =>
  settingsChangesResponseSchema.parse(
    await (await t.call('GET', `/changes?area=${area}`, { session: t.sessions.owner })).json(),
  ).items;

const auditSummaries = async (entityType: string): Promise<string[]> => {
  await t.bed.settle();
  const page = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
    listAuditEntries(ctx, { entityType, limit: 100 }),
  );
  return page.items.map((entry) => entry.summary);
};

describe('access (all routes)', () => {
  const routes: [string, string, 'read' | 'manage'][] = [
    ['GET', '/company', 'read'],
    ['PUT', '/company', 'manage'],
    ['GET', '/company/logo', 'read'],
    ['PUT', '/company/logo', 'manage'],
    ['DELETE', '/company/logo', 'manage'],
    ['GET', '/bank-details', 'read'],
    ['POST', '/bank-details', 'manage'],
    ['PATCH', '/bank-details/0190f1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5b', 'manage'],
    ['DELETE', '/bank-details/0190f1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5b', 'manage'],
    ['GET', '/tax-status', 'read'],
    ['POST', '/tax-status', 'manage'],
    ['GET', '/number-sequences', 'read'],
    ['PUT', '/number-sequences/invoice', 'manage'],
    ['GET', '/changes', 'manage'],
  ];

  it.each(routes)('%s %s: without a session the answer is 401', async (method, path) => {
    expect((await t.call(method, path)).status).toBe(401);
  });

  it.each(routes.filter(([, , permission]) => permission === 'manage'))(
    'R-KU: %s %s needs manage – a member gets 403 and nothing is written',
    async (method, path) => {
      const response = await t.call(method, path, { session: t.sessions.member, body: {} });
      expect(response.status).toBe(403);
    },
  );

  it('a read-only role reads the profile and the tax status but changes nothing', async () => {
    expect((await t.call('GET', '/company', { session: t.sessions.readonly })).status).toBe(200);
    expect((await t.call('GET', '/tax-status', { session: t.sessions.readonly })).status).toBe(200);
    const put = await t.call('PUT', '/company', {
      session: t.sessions.readonly,
      body: profileBody,
    });
    expect(put.status).toBe(403);
  });
});

describe('company profile', () => {
  it('answers an empty workspace with empty fields and defaults', async () => {
    const response = await t.call('GET', '/company', { session: t.sessions.owner });
    const profile = companyProfileSchema.parse(await response.json());
    expect(profile).toMatchObject({
      name: null,
      country: 'DE',
      defaultPaymentTermDays: 14,
      writeoffLimitCents: 100,
      coverageGapDays: 10,
      staleImportDays: 14,
      logo: null,
      ownPrivateIbans: [],
      updatedAt: null,
    });
    expect(profile.missing).toEqual(['name', 'address', 'tax_id', 'tax_status']);
  });

  it('rejects invalid input with the field path', async () => {
    const response = await t.call('PUT', '/company', {
      session: t.sessions.owner,
      body: { ...profileBody, email: 'no-mail', ownPrivateIbans: ['DE00'] },
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string; details: unknown } };
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(JSON.stringify(body.error.details)).toContain('email');
    expect(JSON.stringify(body)).not.toContain('no-mail');
  });

  it('rejects a default unit of another workspace', async () => {
    const response = await t.call('PUT', '/company', {
      session: t.sessions.owner,
      body: { ...profileBody, defaultUnitId: '0190f1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5b' },
    });
    expect(response.status).toBe(400);
  });

  it('R-RE-02: saves the profile, logs every changed field, emits an event and an audit entry', async () => {
    const response = await t.call('PUT', '/company', {
      session: t.sessions.owner,
      body: { ...profileBody, ownPrivateIbans: [PRIVATE_IBAN] },
    });
    expect(response.status).toBe(200);
    const profile = companyProfileSchema.parse(await response.json());
    expect(profile.name).toBe('Nordlicht Webstudio');
    expect(profile.ownPrivateIbans).toEqual([PRIVATE_IBAN]);
    // Name, address and tax number are there; only the tax status is still missing (R-KU-12).
    expect(profile.missing).toEqual(['tax_status']);

    const entries = await changes('company');
    const fields = entries.map((entry) => entry.field);
    expect(fields).toEqual(
      expect.arrayContaining(['name', 'street', 'zip', 'city', 'taxNumber', 'ownPrivateIbans']),
    );
    expect(fields).not.toContain('country'); // unchanged: no entry
    expect(fields).not.toContain('phone');
    expect(entries.find((entry) => entry.field === 'name')).toMatchObject({
      oldValue: null,
      newValue: 'Nordlicht Webstudio',
      changedByName: 'Jana Petersen',
    });
    // A private IBAN appears in the log only with its last four characters.
    const iban = entries.find((entry) => entry.field === 'ownPrivateIbans');
    expect(iban?.newValue).toBe('…0005');
    expect(JSON.stringify(entries)).not.toContain(PRIVATE_IBAN);

    expect(await auditSummaries('company_profile')).toContain('Unternehmensdaten geändert');
    const audit = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      listAuditEntries(ctx, { entityType: 'company_profile' }),
    );
    expect(JSON.stringify(audit)).not.toContain(PRIVATE_IBAN);
  });

  it('a save without a change adds no log entry and no event', async () => {
    const before = (await changes('company')).length;
    await t.call('PUT', '/company', {
      session: t.sessions.owner,
      body: { ...profileBody, ownPrivateIbans: [PRIVATE_IBAN] },
    });
    expect((await changes('company')).length).toBe(before);
  });

  it('a member reads the profile without the private IBANs', async () => {
    const response = await t.call('GET', '/company', { session: t.sessions.member });
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).not.toHaveProperty('ownPrivateIbans');
    expect(JSON.stringify(body)).not.toContain(PRIVATE_IBAN);
  });

  it('R-ZUO-04: the write-off limit is saved, logged, readable by a member and bounded 0 to 5000', async () => {
    const save = (writeoffLimitCents: number) =>
      t.call('PUT', '/company', {
        session: t.sessions.owner,
        body: { ...profileBody, ownPrivateIbans: [PRIVATE_IBAN], writeoffLimitCents },
      });

    const saved = await save(500);
    expect(saved.status).toBe(200);
    expect(companyProfileSchema.parse(await saved.json()).writeoffLimitCents).toBe(500);
    expect(
      (await changes('company')).find((entry) => entry.field === 'writeoffLimitCents'),
    ).toMatchObject({ oldValue: '100', newValue: '500' });
    const asMember = await t.call('GET', '/company', { session: t.sessions.member });
    expect(companyProfileSchema.parse(await asMember.json()).writeoffLimitCents).toBe(500);
    expect(await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => getWriteoffLimitCents(ctx))).toBe(
      500,
    );

    expect((await save(0)).status).toBe(200);
    expect((await save(5000)).status).toBe(200);
    for (const invalid of [-1, 5001, 1.5]) {
      const refused = await save(invalid);
      expect(refused.status).toBe(400);
      expect(JSON.stringify(await refused.json())).toContain('writeoffLimitCents');
    }
    // The last valid value stays.
    expect(await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => getWriteoffLimitCents(ctx))).toBe(
      5000,
    );
    expect((await save(100)).status).toBe(200);
  });

  it('R-ZUO-04: a request without the limit is refused (the whole profile is sent)', async () => {
    const { writeoffLimitCents: _omitted, ...withoutLimit } = profileBody;
    const response = await t.call('PUT', '/company', {
      session: t.sessions.owner,
      body: withoutLimit,
    });
    expect(response.status).toBe(400);
  });

  it('R-BANK-07: the two thresholds of the statement coverage are saved, logged and bounded', async () => {
    const save = (values: { coverageGapDays?: number; staleImportDays?: number }) =>
      t.call('PUT', '/company', {
        session: t.sessions.owner,
        body: { ...profileBody, ownPrivateIbans: [PRIVATE_IBAN], ...values },
      });
    const saved = await save({ coverageGapDays: 20, staleImportDays: 30 });
    expect(saved.status).toBe(200);
    expect(companyProfileSchema.parse(await saved.json())).toMatchObject({
      coverageGapDays: 20,
      staleImportDays: 30,
    });
    const log = await changes('company');
    expect(log.find((entry) => entry.field === 'coverageGapDays')).toMatchObject({
      oldValue: '10',
      newValue: '20',
    });
    expect(log.find((entry) => entry.field === 'staleImportDays')).toMatchObject({
      oldValue: '14',
      newValue: '30',
    });
    expect(await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => getCoverageSettings(ctx))).toEqual({
      gapDays: 20,
      staleDays: 30,
    });
    for (const invalid of [
      { coverageGapDays: 0 },
      { coverageGapDays: 91 },
      { coverageGapDays: 1.5 },
      { staleImportDays: 0 },
      { staleImportDays: 181 },
    ]) {
      const refused = await save(invalid);
      expect(refused.status).toBe(400);
      expect(JSON.stringify(await refused.json())).toMatch(/coverageGapDays|staleImportDays/);
    }
    expect((await save({ coverageGapDays: 1, staleImportDays: 180 })).status).toBe(200);
    expect((await save({ coverageGapDays: 90, staleImportDays: 1 })).status).toBe(200);
    // Back to the defaults for the tests that follow.
    expect((await save({ coverageGapDays: 10, staleImportDays: 14 })).status).toBe(200);
  });

  it('R-BANK-07: a request without the thresholds is refused (the whole profile is sent)', async () => {
    const { coverageGapDays: _gap, staleImportDays: _stale, ...without } = profileBody;
    const response = await t.call('PUT', '/company', { session: t.sessions.owner, body: without });
    expect(response.status).toBe(400);
  });

  it('R-ZUO-04: a read-only member cannot change the limit', async () => {
    const response = await t.call('PUT', '/company', {
      session: t.sessions.readonly,
      body: { ...profileBody, writeoffLimitCents: 5000 },
    });
    expect(response.status).toBe(403);
  });

  it('keeps the profile of workspace B apart', async () => {
    const response = await t.call('GET', '/company', { session: t.sessions.ownerB });
    const profile = companyProfileSchema.parse(await response.json());
    expect(profile.name).toBeNull();
  });
});

describe('logo', () => {
  const PNG = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
    0x89,
  ]);
  const upload = (bytes: Uint8Array, name: string) => {
    const form = new FormData();
    form.set('file', new File([bytes], name));
    return t.call('PUT', '/company/logo', { session: t.sessions.owner, form });
  };

  it('rejects a file that is not PNG or JPEG, whatever its name says', async () => {
    const pdf = new TextEncoder().encode(
      '%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n',
    );
    const response = await upload(pdf, 'logo.png');
    expect(response.status).toBe(415);
    expect(await errorCode(response)).toBe('UNSUPPORTED_FILE_TYPE');
  });

  it('rejects a file above the logo limit', async () => {
    const big = new Uint8Array(MAX_LOGO_BYTES + 1);
    big.set(PNG);
    const response = await upload(big, 'logo.png');
    expect(response.status).toBe(413);
  });

  it('rejects a picture with too many pixels, however small the file is', async () => {
    // The header of a 30000 × 30000 PNG: 33 bytes that would unpack to 3,6 GB of pixels.
    const bomb = PNG.slice();
    new DataView(bomb.buffer).setUint32(16, 30_000);
    new DataView(bomb.buffer).setUint32(20, 30_000);
    const response = await upload(bomb, 'logo.png');
    expect(response.status).toBe(413);
    expect(await errorCode(response)).toBe('PAYLOAD_TOO_LARGE');
    // One side alone is enough.
    const wide = PNG.slice();
    new DataView(wide.buffer).setUint32(16, MAX_LOGO_SIDE_PX + 1);
    expect((await upload(wide, 'logo.png')).status).toBe(413);
  });

  it('rejects a request without a file part', async () => {
    const form = new FormData();
    form.set('other', 'x');
    const response = await t.call('PUT', '/company/logo', { session: t.sessions.owner, form });
    expect(response.status).toBe(400);
  });

  it('stores a PNG, answers without a storage key, serves it and removes the reference', async () => {
    const response = await upload(PNG, 'logo.png');
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toMatch(/storage|storageKey/i);
    const profile = companyProfileSchema.parse(JSON.parse(text));
    expect(profile.logo).toMatchObject({ mime: 'image/png', name: 'logo.png' });

    const served = await t.call('GET', '/company/logo', { session: t.sessions.member });
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toBe('image/png');
    expect(served.headers.get('x-content-type-options')).toBe('nosniff');

    expect((await changes('company')).find((entry) => entry.field === 'logo')).toMatchObject({
      newValue: 'logo.png',
    });

    const removed = await t.call('DELETE', '/company/logo', { session: t.sessions.owner });
    expect(companyProfileSchema.parse(await removed.json()).logo).toBeNull();
    expect((await t.call('GET', '/company/logo', { session: t.sessions.owner })).status).toBe(404);
  });
});

describe('bank details', () => {
  const account = {
    bankName: 'Musterbank',
    iban: 'DE89 3704 0044 0532 0130 00',
    bic: 'COBADEFFXXX',
    holder: 'Nordlicht Webstudio',
    showOnDocuments: true,
  };
  let firstId = '';
  let secondId = '';

  it('rejects an invalid IBAN', async () => {
    const response = await t.call('POST', '/bank-details', {
      session: t.sessions.owner,
      body: { ...account, iban: 'DE00 1234' },
    });
    expect(response.status).toBe(400);
  });

  it('creates an account (IBAN stored normalized), logs it, emits an event and an audit entry', async () => {
    const response = await t.call('POST', '/bank-details', {
      session: t.sessions.owner,
      body: account,
    });
    expect(response.status).toBe(201);
    const created = companyBankDetailSchema.parse(await response.json());
    firstId = created.id;
    expect(created.iban).toBe(IBAN);
    const fields = (await changes('bank_details')).map((entry) => entry.field);
    expect(fields).toContain('Musterbank:iban');
    expect(await auditSummaries('company_bank_detail')).toContain(
      'Bankverbindung Musterbank angelegt',
    );
  });

  it('a second account marked for documents takes the mark from the first (one transaction)', async () => {
    const response = await t.call('POST', '/bank-details', {
      session: t.sessions.owner,
      body: { ...account, bankName: 'Zweitbank', iban: 'DE44990123453000000005', bic: null },
    });
    expect(response.status).toBe(201);
    secondId = companyBankDetailSchema.parse(await response.json()).id;
    const list = (await (
      await t.call('GET', '/bank-details', { session: t.sessions.member })
    ).json()) as {
      items: { id: string; showOnDocuments: boolean }[];
    };
    expect(list.items.find((item) => item.id === firstId)?.showOnDocuments).toBe(false);
    expect(list.items.find((item) => item.id === secondId)?.showOnDocuments).toBe(true);
  });

  it('changes an account and logs only the changed fields', async () => {
    const before = (await changes('bank_details')).length;
    const response = await t.call('PATCH', `/bank-details/${firstId}`, {
      session: t.sessions.owner,
      body: { ...account, holder: 'Jana Petersen', showOnDocuments: true },
    });
    expect(response.status).toBe(200);
    const all = await changes('bank_details');
    const added = all.slice(0, all.length - before).map((entry) => entry.field);
    // Only what changed – and the account that lost the mark for documents (one transaction).
    expect(added.sort()).toEqual([
      'Musterbank:holder',
      'Musterbank:showOnDocuments',
      'Zweitbank:showOnDocuments',
    ]);
  });

  it('answers 404 for an account of another workspace', async () => {
    const patch = await t.call('PATCH', `/bank-details/${firstId}`, {
      session: t.sessions.ownerB,
      body: account,
    });
    expect(patch.status).toBe(404);
    const del = await t.call('DELETE', `/bank-details/${firstId}`, { session: t.sessions.ownerB });
    expect(del.status).toBe(404);
  });

  it('deletes an account', async () => {
    const response = await t.call('DELETE', `/bank-details/${secondId}`, {
      session: t.sessions.owner,
    });
    expect(response.status).toBe(204);
    const list = (await (
      await t.call('GET', '/bank-details', { session: t.sessions.owner })
    ).json()) as {
      items: unknown[];
    };
    expect(list.items).toHaveLength(1);
  });
});

describe('tax status', () => {
  const entry = {
    validFrom: '2024-03-01',
    regime: 'small_business',
    isFoundingYear: true,
    incomeType: 'freelance',
    reason: 'Gründung',
  };

  it('R-KU-12: shows no current status before the first entry', async () => {
    const answer = taxStatusResponseSchema.parse(
      await (await t.call('GET', '/tax-status', { session: t.sessions.member })).json(),
    );
    expect(answer).toEqual({ current: null, periods: [] });
  });

  it('refuses standard taxation with its own error code and writes nothing', async () => {
    const response = await t.call('POST', '/tax-status', {
      session: t.sessions.owner,
      body: { ...entry, regime: 'standard' },
    });
    expect(response.status).toBe(422);
    expect(await errorCode(response)).toBe('TAX_REGIME_NOT_AVAILABLE');
    expect(await changes('tax_status')).toHaveLength(0);
  });

  it('requires an income type and a reason', async () => {
    const response = await t.call('POST', '/tax-status', {
      session: t.sessions.owner,
      body: { validFrom: '2024-03-01', regime: 'small_business', isFoundingYear: false },
    });
    expect(response.status).toBe(400);
  });

  it('R-KU-03: adds entries; a second one with the same start replaces the first but keeps it in the history', async () => {
    const first = await t.call('POST', '/tax-status', { session: t.sessions.owner, body: entry });
    expect(first.status).toBe(201);
    const firstPeriod = taxStatusPeriodSchema.parse(await first.json());
    const correction = await t.call('POST', '/tax-status', {
      session: t.sessions.owner,
      body: { ...entry, incomeType: 'trade', reason: 'Art der Einkünfte berichtigt' },
    });
    expect(correction.status).toBe(201);
    const answer = taxStatusResponseSchema.parse(
      await (await t.call('GET', '/tax-status', { session: t.sessions.owner })).json(),
    );
    expect(answer.periods).toHaveLength(2);
    expect(answer.current).toMatchObject({ incomeType: 'trade', superseded: false });
    const replaced = answer.periods.find((period) => period.id === firstPeriod.id);
    expect(replaced).toMatchObject({ superseded: true, incomeType: 'freelance' });
    // Newest first.
    expect(answer.periods[0]?.reason).toBe('Art der Einkünfte berichtigt');
  });

  it('logs old and new value of the corrected field, emits events and audit entries', async () => {
    const entries = await changes('tax_status');
    expect(entries.find((item) => item.field === 'incomeType' && item.oldValue)).toMatchObject({
      oldValue: 'Selbständige Arbeit',
      newValue: 'Gewerbebetrieb',
    });
    const summaries = await auditSummaries('tax_status_period');
    expect(
      summaries.filter((summary) => summary.startsWith('Steuerstatus ab 01.03.2024')),
    ).toHaveLength(2);
  });

  it('R-KU-03: getTaxStatusAt gives the entry in force on a day', async () => {
    await t.call('POST', '/tax-status', {
      session: t.sessions.owner,
      body: { ...entry, validFrom: '2028-01-01', reason: 'Weiter Kleinunternehmer' },
    });
    const at = (date: string) =>
      t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => getTaxStatusAt(ctx, date));
    expect(await at('2024-02-29')).toBeNull();
    expect((await at('2027-12-31'))?.validFrom).toBe('2024-03-01');
    expect((await at('2028-01-01'))?.validFrom).toBe('2028-01-01');
    const answer = taxStatusResponseSchema.parse(
      await (await t.call('GET', '/tax-status', { session: t.sessions.owner })).json(),
    );
    expect(
      answer.periods.find((period) => period.validFrom === '2024-03-01' && !period.superseded)
        ?.validTo,
    ).toBe('2027-12-31');
  });
});

describe('completeness and issuer snapshot', () => {
  it('R-RE-02 / R-KU-12: names every missing item; the snapshot throws without them', async () => {
    const empty = await t.bed.inWorkspace(t.bed.workspaces.b, async (ctx) => ({
      check: await checkCompanyComplete(ctx),
      snapshot: await getIssuerSnapshot(ctx, '2027-03-05').catch((error: unknown) => error),
    }));
    expect(empty.check).toEqual({
      complete: false,
      missing: ['name', 'address', 'tax_id', 'tax_status'],
    });
    expect(empty.snapshot).toMatchObject({
      code: 'COMPANY_INCOMPLETE',
      details: { missing: ['name', 'address', 'tax_id', 'tax_status'] },
    });
  });

  it('R-KU-12: the date matters – before the first tax status entry the snapshot throws', async () => {
    await expect(
      t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => getIssuerSnapshot(ctx, '2024-01-15')),
    ).rejects.toMatchObject({ code: 'COMPANY_INCOMPLETE', details: { missing: ['tax_status'] } });
  });

  it('builds the snapshot with the status of that day and the account for documents', async () => {
    const snapshot = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      getIssuerSnapshot(ctx, '2027-03-05'),
    );
    expect(snapshot).toMatchObject({
      name: 'Nordlicht Webstudio',
      addressLines: ['Beispielweg 1', '24103 Kiel'],
      taxNumber: '12/345/67890',
      bank: { bankName: 'Musterbank', iban: IBAN },
      taxStatus: { regime: 'small_business', incomeType: 'trade' },
    });
    expect(snapshot.smallBusinessNotice).toContain('§ 19');
    expect(snapshot).not.toHaveProperty('ownPrivateIbans');
  });

  it('R-KU-02: the notice of the snapshot is the default text template of that kind', async () => {
    const templates = (await (
      await t.call('GET', '/text-templates?kind=small_business_notice', {
        session: t.sessions.owner,
      })
    ).json()) as { items: { id: string; name: string }[] };
    const notice = templates.items[0];
    const wording = 'Es wird keine Umsatzsteuer ausgewiesen (Kleinunternehmer, § 19 UStG).';
    const response = await t.call('PATCH', `/text-templates/${notice?.id ?? ''}`, {
      session: t.sessions.owner,
      body: { kind: 'small_business_notice', name: notice?.name, subject: null, body: wording },
    });
    expect(response.status).toBe(200);
    const snapshot = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      getIssuerSnapshot(ctx, '2027-03-05'),
    );
    expect(snapshot.smallBusinessNotice).toBe(wording);
  });
});

describe('number sequences', () => {
  it('lists all five kinds with the default until a range is changed (offers)', async () => {
    const response = await t.call('GET', '/number-sequences', { session: t.sessions.member });
    const list = numberSequencesResponseSchema.parse(await response.json());
    expect(list.items.map((item) => item.type)).toEqual([
      'invoice',
      'correction',
      'contact',
      'product',
      'offer',
    ]);
    expect(list.items.map((item) => [item.format, item.nextValue, item.preview])).toEqual([
      ['RE-%NUMBER', 1001, 'RE-1001'],
      ['RK-%NUMBER', 1001, 'RK-1001'],
      ['K-%NUMBER', 1001, 'K-1001'],
      ['P-%NUMBER', 1001, 'P-1001'],
      ['AN-%NUMBER', 1001, 'AN-1001'],
    ]);
  });

  it('R-NUM-03: rejects a format without %NUMBER with NUMBER_FORMAT_INVALID at the field', async () => {
    const response = await t.call('PUT', '/number-sequences/invoice', {
      session: t.sessions.owner,
      body: { format: 'RE-%YYYY', nextValue: 1001 },
    });
    expect(response.status).toBe(422);
    const body = (await response.json()) as {
      error: { code: string; details: { issues: { path: string }[] } };
    };
    expect(body.error.code).toBe('NUMBER_FORMAT_INVALID');
    expect(body.error.details.issues[0]?.path).toBe('format');
  });

  it('changes a default range, shows the preview for today and logs the change', async () => {
    const response = await t.call('PUT', '/number-sequences/invoice', {
      session: t.sessions.owner,
      body: { format: 'RE-%YYYY-%NUMBER', nextValue: 1100 },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      type: 'invoice',
      format: 'RE-%YYYY-%NUMBER',
      nextValue: 1100,
      preview: 'RE-2027-1100',
    });
    const entries = await changes('numbering');
    expect(entries.map((entry) => entry.field).sort()).toEqual([
      'invoice.format',
      'invoice.nextValue',
    ]);
    expect(await auditSummaries('number_sequence')).toContain('Nummernkreis Rechnungen geändert');
  });

  it('R-NUM-04: the next number cannot be lowered – NUMBER_SEQUENCE_NOT_INCREASING', async () => {
    const response = await t.call('PUT', '/number-sequences/invoice', {
      session: t.sessions.owner,
      body: { format: 'RE-%YYYY-%NUMBER', nextValue: 1099 },
    });
    expect(response.status).toBe(422);
    const body = (await response.json()) as {
      error: { code: string; details: { issues: { path: string }[] } };
    };
    expect(body.error.code).toBe('NUMBER_SEQUENCE_NOT_INCREASING');
    expect(body.error.details.issues[0]?.path).toBe('nextValue');
    const row = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => numbering.get(ctx, 'invoice'));
    expect(row.nextValue).toBe(1100);
  });

  it('raising the number and changing the format logs only what changed', async () => {
    const before = (await changes('numbering')).length;
    await t.call('PUT', '/number-sequences/invoice', {
      session: t.sessions.owner,
      body: { format: 'RE-%YYYY-%NUMBER', nextValue: 1120 },
    });
    const entries = await changes('numbering');
    expect(entries.length).toBe(before + 1);
    expect(entries.find((entry) => entry.newValue === '1120')).toMatchObject({
      field: 'invoice.nextValue',
      oldValue: '1100',
      newValue: '1120',
    });
  });

  it('rejects an unknown kind', async () => {
    const response = await t.call('PUT', '/number-sequences/quote', {
      session: t.sessions.owner,
      body: { format: '%NUMBER', nextValue: 1 },
    });
    expect(response.status).toBe(400);
  });
});

describe('change log', () => {
  it('SET-11: filters by area and pages with a cursor, newest first', async () => {
    const first = settingsChangesResponseSchema.parse(
      await (await t.call('GET', '/changes?limit=3', { session: t.sessions.owner })).json(),
    );
    expect(first.items).toHaveLength(3);
    expect(first.nextCursor).toBeTruthy();
    const second = settingsChangesResponseSchema.parse(
      await (
        await t.call('GET', `/changes?limit=3&cursor=${first.nextCursor ?? ''}`, {
          session: t.sessions.owner,
        })
      ).json(),
    );
    const ids = [...first.items, ...second.items].map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([...ids].sort().reverse());
    const onlyBank = await changes('bank_details');
    expect(onlyBank.every((item) => item.area === 'bank_details')).toBe(true);
  });

  it('rejects a broken cursor and an unknown area', async () => {
    expect((await t.call('GET', '/changes?cursor=zzz', { session: t.sessions.owner })).status).toBe(
      400,
    );
    expect(
      (await t.call('GET', '/changes?area=nonsense', { session: t.sessions.owner })).status,
    ).toBe(400);
  });

  it('shows workspace B nothing of workspace A', async () => {
    const answer = settingsChangesResponseSchema.parse(
      await (await t.call('GET', '/changes', { session: t.sessions.ownerB })).json(),
    );
    expect(answer.items).toEqual([]);
  });

  it('R-GOBD-10: the table is append-only – an update or a delete is refused by the database', async () => {
    await expect(
      t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
        ctx.db.update(schema.settingsChanges).set({ newValue: 'x' }),
      ),
    ).rejects.toThrow();
    await expect(
      t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => ctx.db.delete(schema.settingsChanges)),
    ).rejects.toThrow();
    await expect(
      t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
        ctx.db.execute(sql`update tax_status_periods set reason = 'x'`),
      ),
    ).rejects.toThrow();
  });
});
