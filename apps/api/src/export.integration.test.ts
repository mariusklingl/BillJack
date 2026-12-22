// Acceptance of the export (SET-12): the archive of everything and the archive
// of one year for the tax adviser – built by a job from what every module announces, delivered
// once through a short-lived address bound to the session, free of secrets. Invented data only.
import { createHash } from 'node:crypto';
import {
  exportDownloadTicketSchema,
  exportJobListResponseSchema,
  exportJobSchema,
  exportManifestSchema,
  exportNotReadyDetailsSchema,
  type ExportJob,
  type ExportManifest,
} from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { euerSchemaFor } from '@billjack/domain';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defineExportSource, secrets } from './kernel/index.ts';
import {
  createCustomer,
  createLine,
  finalizedInvoice,
  setUpCompany,
  startExportBed,
  type ExportBed,
} from './export-bed.ts';
import { readZip, type ReadZipEntry } from './modules/export/public.ts';

let t: ExportBed;
let customerId: string;

const text = (entry: ReadZipEntry): string => Buffer.from(entry.bytes).toString('utf8');
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

async function json<T>(response: Response, status: number): Promise<T> {
  expect(response.status, await response.clone().text()).toBe(status);
  return (await response.json()) as T;
}

async function errorOf(response: Response, status: number) {
  expect(response.status, await response.clone().text()).toBe(status);
  return ((await response.json()) as { error: { code: string; details?: Record<string, unknown> } })
    .error;
}

async function requestFull(session = t.sessions.owner): Promise<ExportJob> {
  return exportJobSchema.parse(
    await json(await t.call('POST', '/full', { session, body: {} }), 201),
  );
}

async function requestYear(year: number, session = t.sessions.owner): Promise<ExportJob> {
  return exportJobSchema.parse(
    await json(await t.call('POST', '/tax-year', { session, body: { year } }), 201),
  );
}

async function jobOf(id: string, session = t.sessions.owner): Promise<ExportJob> {
  return exportJobSchema.parse(await json(await t.call('GET', `/jobs/${id}`, { session }), 200));
}

/** Requests the archive, runs the job, takes the address and downloads once. */
async function fetchArchive(
  job: ExportJob,
  session = t.sessions.owner,
): Promise<{ entries: ReadZipEntry[]; manifest: ExportManifest; bytes: Uint8Array }> {
  await t.settle();
  const done = await jobOf(job.id, session);
  expect(done.status).toBe('done');
  const ticket = exportDownloadTicketSchema.parse(
    await json(await t.call('POST', `/jobs/${job.id}/ticket`, { session, body: {} }), 200),
  );
  const response = await t.request('POST', ticket.url.replace('/api/v1', ''), {
    session,
    body: {},
  });
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toBe('application/zip');
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const bytes = new Uint8Array(await response.arrayBuffer());
  const entries = readZip(bytes);
  const manifestEntry = entries.find((entry) => entry.name === 'manifest.json');
  if (!manifestEntry) throw new Error('no manifest');
  return {
    entries,
    manifest: exportManifestSchema.parse(JSON.parse(text(manifestEntry))),
    bytes,
  };
}

beforeAll(async () => {
  t = await startExportBed();
  await setUpCompany(t);
  customerId = await createCustomer(t);
  await finalizedInvoice(t, customerId, 120_00, '2027-01-20');
  await finalizedInvoice(t, customerId, 80_00, '2027-02-10');
  await finalizedInvoice(t, customerId, 50_00, '2026-11-05');
  await createLine(t, { amountCents: 120_00, bookingDate: '2027-02-01' });
  await createLine(t, { amountCents: 33_00, bookingDate: '2026-12-02' });
  // A contact whose name a spreadsheet would run as a formula.
  await t.inA(async (ctx) => {
    await ctx.db.insert(schema.contacts).values({
      id: uuidv7(),
      workspaceId: ctx.workspaceId,
      number: 'K-9',
      kind: 'organization',
      roles: ['customer'],
      organizationName: '=HYPERLINK("https://evil.example")',
      isBusiness: true,
      displayName: '=HYPERLINK("https://evil.example")',
    });
  });
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

describe('the full export', () => {
  it('SET-12: holds every table as CSV and JSON, every file once, and a manifest with SHA-256', async () => {
    const { entries, manifest, bytes } = await fetchArchive(await requestFull());
    expect(manifest.kind).toBe('full');
    expect(manifest.year).toBeNull();

    // Every entry except the manifest is listed once, with the right size and hash.
    const listed = [
      ...manifest.tables.flatMap((table) => [table.csv, table.json]),
      ...manifest.files,
      ...manifest.documents,
    ];
    const names = entries.map((entry) => entry.name).filter((name) => name !== 'manifest.json');
    expect([...names].sort()).toEqual(listed.map((entry) => entry.path).sort());
    expect(new Set(names).size).toBe(names.length);
    for (const entry of listed) {
      const found = entries.find((candidate) => candidate.name === entry.path);
      expect(found && sha256(found.bytes), entry.path).toBe(entry.sha256);
      expect(found?.bytes.length, entry.path).toBe(entry.bytes);
    }

    // Rows: the JSON of a table has as many rows as the manifest says and as the database has.
    const invoicesTable = manifest.tables.find((table) => table.name === 'invoices');
    const inDatabase = await t.inA((ctx) =>
      ctx.db.select({ id: schema.invoices.id }).from(schema.invoices),
    );
    expect(invoicesTable?.rows).toBe(inDatabase.length);
    expect(inDatabase.length).toBeGreaterThanOrEqual(3);
    const invoiceJson = entries.find((entry) => entry.name === invoicesTable?.json.path);
    expect(JSON.parse(invoiceJson ? text(invoiceJson) : '[]')).toHaveLength(inDatabase.length);
    for (const name of ['contacts', 'transactions', 'files', 'audit_log', 'number_sequences']) {
      expect(
        manifest.tables.map((table) => table.name),
        name,
      ).toContain(name);
    }
    expect(manifest.skippedDocuments).toEqual([]);

    // Files: exactly the files of the workspace, each once, under its own ID, bytes as stored.
    // The archives of earlier exports are not part of an export.
    const stored = (await t.inA((ctx) => ctx.db.select().from(schema.files))).filter(
      (row) => row.mime !== 'application/zip',
    );
    expect(manifest.files.map((file) => file.id).sort()).toEqual(
      stored.map((row) => row.id).sort(),
    );
    expect(manifest.files.length).toBeGreaterThanOrEqual(3);
    for (const row of stored) {
      const listedFile = manifest.files.find((file) => file.id === row.id);
      expect(listedFile?.sha256).toBe(row.sha256);
      expect(listedFile?.path.startsWith(`dateien/${row.id}-`)).toBe(true);
    }
    expect(bytes.length).toBeGreaterThan(0);
  });

  it('SET-12: the job records size, hash and counts, and the hash is the archive’s', async () => {
    const job = await requestFull();
    const { bytes } = await fetchArchive(job);
    const done = await jobOf(job.id);
    expect(done.sha256).toBe(sha256(bytes));
    expect(done.sizeBytes).toBe(bytes.length);
    expect(done.tableCount).toBeGreaterThan(10);
    expect(done.rowCount).toBeGreaterThan(0);
    expect(done.fileCount).toBeGreaterThanOrEqual(3);
    expect(done.expiresAt).not.toBeNull();
    expect(done.downloadedAt).not.toBeNull();
    const stored = await t.inA((ctx) =>
      ctx.db
        .select()
        .from(schema.files)
        .where(eq(schema.files.sha256, sha256(bytes))),
    );
    expect(stored).toHaveLength(1);
    expect(stored[0]?.mime).toBe('application/zip');
  });

  it('docs/security.md §6: CSV cells that a spreadsheet would run as a formula are defused', async () => {
    const { entries, manifest } = await fetchArchive(await requestFull());
    const contacts = manifest.tables.find((table) => table.name === 'contacts');
    const csv = entries.find((entry) => entry.name === contacts?.csv.path);
    const content = csv ? text(csv) : '';
    expect(content).toContain(`'=HYPERLINK`);
    for (const entry of entries.filter((candidate) => candidate.name.endsWith('.csv'))) {
      for (const line of text(entry)
        .replace(/^\uFEFF/u, '')
        .split('\r\n')) {
        for (const cell of line.split(';')) {
          expect(cell, entry.name).not.toMatch(/^[=+@\t]/u);
        }
      }
    }
    // The JSON keeps the original value: it is data, not a spreadsheet.
    const json = entries.find((entry) => entry.name === contacts?.json.path);
    expect(json ? text(json) : '').toContain('=HYPERLINK');
  });

  it('SET-12: no secret is in the archive – no field name, no value (password hash, sealed keys, tokens, webhook secrets)', async () => {
    const PLAIN = [
      'SMTP-PLAIN-SECRET-4711',
      'IMAP-PLAIN-SECRET-4712',
      'WEBHOOK-PLAIN-SECRET-4713',
      'AI-PLAIN-KEY-4714',
    ];
    const HASHES = {
      password: 'ARGON2-HASH-VALUE-4715',
      token: 'a1'.repeat(32),
      session: 'SESSION-TOKEN-VALUE-4716',
    };
    const sealed = await t.inA(async (ctx) => {
      const smtp = await secrets.seal(ctx, 'mail_account.smtp', PLAIN[0] ?? '');
      const imap = await secrets.seal(ctx, 'mail_account.imap', PLAIN[1] ?? '');
      const hook = await secrets.seal(ctx, 'webhook.secret', PLAIN[2] ?? '');
      const key = await secrets.seal(ctx, 'ai.api_key', PLAIN[3] ?? '');
      await ctx.db.insert(schema.mailAccounts).values({
        workspaceId: ctx.workspaceId,
        fromName: 'Nordlicht Webstudio',
        fromEmail: 'hallo@billjack.example',
        smtpHost: 'smtp.billjack.example',
        smtpPort: 587,
        smtpSecurity: 'starttls',
        smtpUsername: 'smtp-user-4717',
        smtpSecretEnc: smtp.ciphertext,
        smtpKeyVersion: smtp.keyVersion,
        imapHost: 'imap.billjack.example',
        imapPort: 993,
        imapSecurity: 'tls',
        imapUsername: 'imap-user-4718',
        imapSecretEnc: imap.ciphertext,
        imapKeyVersion: imap.keyVersion,
        sentFolder: 'Sent',
      });
      await ctx.db.insert(schema.webhooks).values({
        workspaceId: ctx.workspaceId,
        url: 'https://hooks.billjack.example/in',
        events: ['invoice.finalized'],
        secretEnc: hook.ciphertext,
        secretKeyVersion: hook.keyVersion,
        createdBy: t.bed.users.owner.id,
      });
      await ctx.db.insert(schema.aiSettings).values({
        workspaceId: ctx.workspaceId,
        model: 'claude-sonnet-5-5',
        apiKeyEnc: key.ciphertext,
        apiKeyKeyVersion: key.keyVersion,
        apiKeyLast4: '4714',
        monthlyCallLimit: 100,
      });
      await ctx.db.insert(schema.apiTokens).values({
        workspaceId: ctx.workspaceId,
        userId: t.bed.users.owner.id,
        name: 'Skript',
        tokenPrefix: 'bj_abcdefgh',
        tokenHash: HASHES.token,
        scopes: ['read'],
        expiresAt: new Date('2028-01-01T00:00:00Z'),
      });
      return [smtp.ciphertext, imap.ciphertext, hook.ciphertext, key.ciphertext];
    });
    await t.bed.runtime.db.insert(schema.accounts).values({
      userId: t.bed.users.owner.id,
      accountId: 'credential-4719',
      providerId: 'credential',
      password: HASHES.password,
    });

    const { entries, manifest } = await fetchArchive(await requestFull());
    const everything = entries.map((entry) => `${entry.name}\n${text(entry)}`).join('\n');
    // Values: the plain secrets, their sealed forms, the hashes, the usernames of the mailbox.
    for (const value of [
      ...PLAIN,
      ...sealed,
      ...Object.values(HASHES),
      'smtp-user-4717',
      'imap-user-4718',
    ]) {
      expect(everything.includes(value), value).toBe(false);
    }
    // Field names and tables of secrets.
    for (const name of [
      'smtp_secret_enc',
      'imap_secret_enc',
      'secret_enc',
      'secret_key_version',
      'api_key_enc',
      'api_key_key_version',
      'api_key_last4',
      'token_hash',
      'password_hash',
      'two_factors',
      'storage_key',
      'api_tokens',
    ]) {
      expect(everything.includes(name), name).toBe(false);
    }
    const exported = manifest.tables.map((table) => table.name);
    for (const table of [
      'users',
      'sessions',
      'accounts',
      'api_tokens',
      'webhook_deliveries',
      'digest_runs',
    ]) {
      expect(exported, table).not.toContain(table);
    }
    // What is harmless of these tables is there.
    expect(exported).toContain('mail_accounts');
    expect(exported).toContain('webhooks');
    expect(exported).toContain('ai_settings');
  });
});

describe('the export for the tax adviser', () => {
  it('SET-12: holds the invoices, bank lines and files of the year only, with EÜR and a manifest', async () => {
    const { entries, manifest } = await fetchArchive(await requestYear(2027));
    expect(manifest.kind).toBe('tax_year');
    expect(manifest.year).toBe(2027);

    const rowsOf = (name: string): Array<Record<string, unknown>> => {
      const table = manifest.tables.find((candidate) => candidate.name === name);
      const entry = entries.find((candidate) => candidate.name === table?.json.path);
      return JSON.parse(entry ? text(entry) : '[]') as Array<Record<string, unknown>>;
    };
    const invoiceRows = rowsOf('invoices');
    expect(invoiceRows).toHaveLength(2);
    for (const row of invoiceRows)
      expect(String(row['invoice_date']).startsWith('2027-')).toBe(true);
    const lines = rowsOf('transactions');
    expect(lines).toHaveLength(1);
    expect(lines[0]?.['booking_date']).toBe('2027-02-01');
    // Items follow their invoices.
    expect(rowsOf('invoice_items').length).toBeGreaterThanOrEqual(2);
    for (const item of rowsOf('invoice_items')) {
      expect(invoiceRows.map((row) => row['id'])).toContain(item['invoice_id']);
    }
    // Tables without a year come along only with the rows the year's rows point at (R-GOBD-06):
    // the customer of the invoices, not the contact nothing of 2027 names; no audit log.
    const names = manifest.tables.map((table) => table.name);
    expect(rowsOf('contacts').map((row) => row['id'])).toEqual([customerId]);
    expect(names).not.toContain('audit_log');

    // The files: the PDFs of the two invoices, once each, and nothing else.
    const pdfIds = invoiceRows.map((row) => row['pdf_file_id']);
    expect(manifest.files.map((file) => file.id).sort()).toEqual([...pdfIds].sort());
    // The documents: EÜR as PDF and as ELSTER help, the register of assets, the read-me.
    expect(manifest.skippedDocuments).toEqual([]);
    const documents = manifest.documents.map((document) => document.path);
    expect(documents).toContain('unterlagen/EÜR 2027.pdf');
    expect(documents).toContain('unterlagen/EÜR 2027 ELSTER.csv');
    expect(documents).toContain('unterlagen/Anlagenverzeichnis 2027.pdf');
    expect(documents).toContain('LIESMICH.txt');
    const pdf = entries.find((entry) => entry.name === 'unterlagen/EÜR 2027.pdf');
    expect(pdf ? Buffer.from(pdf.bytes.subarray(0, 5)).toString() : '').toBe('%PDF-');
    expect(manifest.skippedDocuments).toEqual([]);
  });

  it('SET-12: a member and the reading auditor may build it; the full export stays the owner’s', async () => {
    const mine = await requestYear(2026, t.sessions.readonly);
    expect(mine.kind).toBe('tax_year');
    await t.settle();
    // The member sees the year export, not the full ones.
    const list = exportJobListResponseSchema.parse(
      await json(await t.call('GET', '/jobs', { session: t.sessions.member }), 200),
    );
    expect(list.items.length).toBeGreaterThan(0);
    expect(list.items.every((item) => item.kind === 'tax_year')).toBe(true);
    const full = (
      await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
        ctx.db.select().from(schema.exportJobs).where(eq(schema.exportJobs.kind, 'full')),
      )
    )[0];
    expect(full).toBeDefined();
    expect(
      (await t.call('GET', `/jobs/${full?.id ?? ''}`, { session: t.sessions.member })).status,
    ).toBe(404);
    expect(
      (
        await t.call('POST', `/jobs/${full?.id ?? ''}/ticket`, {
          session: t.sessions.member,
          body: {},
        })
      ).status,
    ).toBe(404);
  });
});

describe('the download address', () => {
  it('SET-12: works once, only for the session that asked, and only for a short time', async () => {
    const job = await requestYear(2025);
    await t.settle();
    const ticket = exportDownloadTicketSchema.parse(
      await json(
        await t.call('POST', `/jobs/${job.id}/ticket`, { session: t.sessions.owner, body: {} }),
        200,
      ),
    );
    const path = ticket.url.replace('/api/v1', '');
    // Another session (even of the same person) cannot use it.
    const other = t.sessionOf(t.bed.users.owner);
    expect(other).not.toBe(t.sessions.owner);
    expect(
      (await errorOf(await t.request('POST', path, { session: other, body: {} }), 404)).code,
    ).toBe('EXPORT_TICKET_INVALID');
    // No session: 401.
    expect((await t.request('POST', path, { body: {} })).status).toBe(401);
    // The right session takes it – once.
    expect((await t.request('POST', path, { session: t.sessions.owner, body: {} })).status).toBe(
      200,
    );
    expect(
      (await errorOf(await t.request('POST', path, { session: t.sessions.owner, body: {} }), 404))
        .code,
    ).toBe('EXPORT_TICKET_INVALID');
    expect((await jobOf(job.id)).downloadedAt).not.toBeNull();
    // No second address for an archive that was fetched.
    expect(
      (
        await errorOf(
          await t.call('POST', `/jobs/${job.id}/ticket`, { session: t.sessions.owner, body: {} }),
          410,
        )
      ).code,
    ).toBe('EXPORT_ALREADY_DOWNLOADED');
  });

  it('SET-12: an address that is too old does not work; neither does a made-up one', async () => {
    const job = await requestYear(2024);
    await t.settle();
    const ticket = exportDownloadTicketSchema.parse(
      await json(
        await t.call('POST', `/jobs/${job.id}/ticket`, { session: t.sessions.owner, body: {} }),
        200,
      ),
    );
    t.bed.clock.advance(3 * 60 * 1000);
    const path = ticket.url.replace('/api/v1', '');
    expect(
      (await errorOf(await t.request('POST', path, { session: t.sessions.owner, body: {} }), 404))
        .code,
    ).toBe('EXPORT_TICKET_INVALID');
    expect(
      (
        await t.request('POST', `/export/download/${'x'.repeat(43)}`, {
          session: t.sessions.owner,
          body: {},
        })
      ).status,
    ).toBe(404);
    expect(
      (await t.request('POST', `/export/download/short`, { session: t.sessions.owner, body: {} }))
        .status,
    ).toBe(400);
    // A new address for the same archive: allowed until it is fetched.
    const again = exportDownloadTicketSchema.parse(
      await json(
        await t.call('POST', `/jobs/${job.id}/ticket`, { session: t.sessions.owner, body: {} }),
        200,
      ),
    );
    expect(again.url).not.toBe(ticket.url);
  });

  it('SET-12: an archive past its retention is gone', async () => {
    const job = await requestYear(2023);
    await t.settle();
    t.bed.clock.advance(8 * 24 * 3600 * 1000);
    expect(
      (
        await errorOf(
          await t.call('POST', `/jobs/${job.id}/ticket`, { session: t.sessions.owner, body: {} }),
          410,
        )
      ).code,
    ).toBe('EXPORT_EXPIRED');
  });

  it('SET-12: an archive that is not built yet has no address – EXPORT_NOT_READY with its status', async () => {
    const job = await requestYear(2022);
    const answer = await errorOf(
      await t.call('POST', `/jobs/${job.id}/ticket`, { session: t.sessions.owner, body: {} }),
      409,
    );
    expect(answer.code).toBe('EXPORT_NOT_READY');
    expect(exportNotReadyDetailsSchema.parse(answer.details)).toEqual({ status: 'queued' });
    await t.settle();
  });
});

describe('jobs', () => {
  it('SET-12: one job per kind and year at a time – the second request is refused', async () => {
    const first = await requestYear(2021);
    const answer = await errorOf(
      await t.call('POST', '/tax-year', { session: t.sessions.owner, body: { year: 2021 } }),
      409,
    );
    expect(answer.code).toBe('EXPORT_ALREADY_RUNNING');
    // Another year is another job.
    await requestYear(2020);
    await t.settle();
    expect((await jobOf(first.id)).status).toBe('done');
  });

  it('SET-12: two requests at the same moment make one job', async () => {
    const results = await Promise.all([
      t.call('POST', '/tax-year', { session: t.sessions.owner, body: { year: 2017 } }),
      t.call('POST', '/tax-year', { session: t.sessions.member, body: { year: 2017 } }),
    ]);
    expect(results.map((response) => response.status).sort()).toEqual([201, 409]);
    await t.settle();
  });

  it('SET-12: a build that fails is recorded as a code – no text, no archive, and no retry loop', async () => {
    const failing = await startExportBed({
      extraSources: [
        defineExportSource({
          key: 'broken',
          // Not a table of a workspace: reading it fails.
          tables: [{ name: 'broken_table', table: schema.workspaces }],
        }),
      ],
    });
    try {
      const response = await failing.call('POST', '/full', {
        session: failing.sessions.owner,
        body: {},
      });
      const job = exportJobSchema.parse(await json(response, 201));
      await failing.settle();
      const done = exportJobSchema.parse(
        await json(
          await failing.call('GET', `/jobs/${job.id}`, { session: failing.sessions.owner }),
          200,
        ),
      );
      expect(done).toMatchObject({
        status: 'failed',
        failure: 'build_failed',
        sizeBytes: null,
        sha256: null,
      });
      expect(
        (
          await errorOf(
            await failing.call('POST', `/jobs/${job.id}/ticket`, {
              session: failing.sessions.owner,
              body: {},
            }),
            409,
          )
        ).code,
      ).toBe('EXPORT_NOT_READY');
      // The failure released the slot: a new request is possible.
      expect(
        (await failing.call('POST', '/full', { session: failing.sessions.owner, body: {} })).status,
      ).toBe(201);
    } finally {
      await failing.bed.close();
    }
  });

  it('SET-12: a document that cannot be rendered is named in the manifest, the rest is built', async () => {
    const broken = await startExportBed({
      reports: {
        renderPdf: () => Promise.reject(new Error('renderer is down')),
        schemaFor: (year) => {
          const result = euerSchemaFor(year);
          return { ...result, schema: { ...result.schema, verified: true } };
        },
      },
    });
    try {
      await setUpCompany(broken);
      const customer = await createCustomer(broken);
      await finalizedInvoice(broken, customer, 10_00, '2027-01-20');
      const response = await broken.call('POST', '/tax-year', {
        session: broken.sessions.owner,
        body: { year: 2027 },
      });
      const job = exportJobSchema.parse(await json(response, 201));
      await broken.settle();
      const ticket = exportDownloadTicketSchema.parse(
        await json(
          await broken.call('POST', `/jobs/${job.id}/ticket`, {
            session: broken.sessions.owner,
            body: {},
          }),
          200,
        ),
      );
      const archive = await broken.request('POST', ticket.url.replace('/api/v1', ''), {
        session: broken.sessions.owner,
        body: {},
      });
      const entries = readZip(new Uint8Array(await archive.arrayBuffer()));
      const manifestEntry = entries.find((entry) => entry.name === 'manifest.json');
      const manifest = exportManifestSchema.parse(
        JSON.parse(manifestEntry ? text(manifestEntry) : '{}'),
      );
      expect(manifest.skippedDocuments).toContain('reports');
      expect(manifest.tables.find((table) => table.name === 'invoices')?.rows).toBe(1);
    } finally {
      await broken.bed.close();
    }
  });
});

describe('access', () => {
  it('every route: 401 without a session', async () => {
    const id = uuidv7();
    for (const [method, path] of [
      ['GET', '/jobs'],
      ['GET', `/jobs/${id}`],
      ['POST', '/full'],
      ['POST', '/tax-year'],
      ['POST', `/jobs/${id}/ticket`],
      ['POST', `/download/${'a'.repeat(43)}`],
    ] as const) {
      const response = await t.call(method, path, method === 'GET' ? {} : { body: {} });
      expect(response.status, `${method} ${path}`).toBe(401);
    }
  });

  it('the full export: 403 for member and reading auditor', async () => {
    for (const session of [t.sessions.member, t.sessions.readonly]) {
      expect((await errorOf(await t.call('POST', '/full', { session, body: {} }), 403)).code).toBe(
        'FORBIDDEN',
      );
    }
  });

  it('validation: an unknown field, a year out of range or a missing year is refused', async () => {
    // The clock moved on above; the full export needs a fresh check (reauth), so sign in anew.
    const fresh = t.bed.signIn(t.bed.users.owner);
    expect((await t.call('POST', '/full', { session: fresh, body: { x: 1 } })).status).toBe(400);
    // With the old session the full export asks to confirm password and second factor first.
    const stale = await t.call('POST', '/full', { session: t.sessions.owner, body: {} });
    expect(stale.status).toBe(401);
    expect(await stale.text()).toContain('REAUTHENTICATION_REQUIRED');
    expect(
      (await t.call('POST', '/tax-year', { session: t.sessions.owner, body: { year: 1500 } }))
        .status,
    ).toBe(400);
    expect(
      (await t.call('POST', '/tax-year', { session: t.sessions.owner, body: {} })).status,
    ).toBe(400);
    expect((await t.call('GET', '/jobs/not-an-id', { session: t.sessions.owner })).status).toBe(
      400,
    );
  });

  it('a job of another workspace does not exist: 404 – for the job and for its address', async () => {
    const job = await requestYear(2018);
    await t.settle();
    expect((await t.call('GET', `/jobs/${job.id}`, { session: t.sessions.ownerB })).status).toBe(
      404,
    );
    expect(
      (await t.call('POST', `/jobs/${job.id}/ticket`, { session: t.sessions.ownerB, body: {} }))
        .status,
    ).toBe(404);
    const own = exportDownloadTicketSchema.parse(
      await json(
        await t.call('POST', `/jobs/${job.id}/ticket`, { session: t.sessions.owner, body: {} }),
        200,
      ),
    );
    // The address of workspace A does not open in workspace B.
    expect(
      (
        await t.request('POST', own.url.replace('/api/v1', ''), {
          session: t.sessions.ownerB,
          body: {},
        })
      ).status,
    ).toBe(404);
    const list = exportJobListResponseSchema.parse(
      await json(await t.call('GET', '/jobs', { session: t.sessions.ownerB }), 200),
    );
    expect(list.items).toEqual([]);
  });
});
