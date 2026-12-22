// Acceptance: file storage (docs/security.md §7) – type by content, size limit, path
// safety, integrity check on read, safe delivery headers.
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MAX_UPLOAD_BYTES } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { secrets } from '../crypto/secrets-service.ts';
import { runAsSystem } from '../ctx/unit-of-work.ts';
import { startTestbed, type Testbed } from '../testing/testbed.ts';
import { fileResponse } from './delivery.ts';
import { files } from './files-service.ts';
import { createFilesystemStorage, InvalidStorageKeyError } from './filesystem-storage.ts';

let bed: Testbed;

beforeAll(async () => {
  bed = await startTestbed();
}, 180_000);

afterAll(async () => {
  await bed?.close();
});

const encoder = new TextEncoder();
const PDF = encoder.encode('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n%%EOF\n');
const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89,
]);
const XML = encoder.encode(
  '<?xml version="1.0" encoding="UTF-8"?>\n<Invoice><ID>RE-2027-0001</ID></Invoice>\n',
);
const CSV = encoder.encode('Datum;Betrag;Verwendungszweck\n05.03.2027;-12,50;Testbuchung\n');

const store = (bytes: Uint8Array, originalName: string, allowedMimeTypes?: string[]) =>
  bed.inWorkspace(bed.workspaces.a, (ctx) =>
    files.store(ctx, { bytes, originalName, ...(allowedMimeTypes ? { allowedMimeTypes } : {}) }),
  );

describe('FilesService.store', () => {
  it('stores a PDF with hash, size and detected type and emits file.stored', async () => {
    const ref = await store(PDF, 'Rechnung März.pdf');
    expect(ref).toMatchObject({
      name: 'Rechnung März.pdf',
      mime: 'application/pdf',
      sizeBytes: PDF.length,
    });
    expect(ref.sha256).toMatch(/^[0-9a-f]{64}$/);
    const events = await runAsSystem(bed.runtime, 'test', (system) =>
      system.db.select().from(schema.outboxEvents).where(eq(schema.outboxEvents.entityId, ref.id)),
    );
    expect(events.map((event) => event.type)).toEqual(['file.stored']);
  });

  it('detects the type from the content, not from the name (415 for HTML named .pdf)', async () => {
    const html = encoder.encode('<!DOCTYPE html><html><script>alert(1)</script></html>');
    await expect(store(html, 'rechnung.pdf')).rejects.toMatchObject({
      status: 415,
      code: 'UNSUPPORTED_FILE_TYPE',
    });
    expect((await store(PNG, 'scan.pdf')).mime).toBe('image/png');
    await expect(store(new Uint8Array(), 'leer.pdf')).rejects.toMatchObject({ status: 415 });
  });

  it('accepts XML and CSV only where the caller allows them', async () => {
    await expect(store(XML, 'rechnung.xml')).rejects.toMatchObject({ status: 415 });
    await expect(store(CSV, 'umsaetze.csv')).rejects.toMatchObject({ status: 415 });
    expect((await store(XML, 'rechnung.xml', ['application/xml'])).mime).toBe('application/xml');
    expect((await store(CSV, 'umsaetze.csv', ['text/csv'])).mime).toBe('text/csv');
    // Markup inside a cell is text somebody else wrote (a payment reference): the file is taken.
    const cell = encoder.encode('Datum;Zweck;Betrag\n2027-06-01;<script>alert(1)</script>;1\n');
    expect((await store(cell, 'umsaetze.csv', ['text/csv'])).mime).toBe('text/csv');
    // A markup document with the name of a table is not.
    const page = encoder.encode('<html><body>Datum;Betrag\n1;2</body></html>');
    await expect(store(page, 'umsaetze.csv', ['text/csv'])).rejects.toMatchObject({
      status: 415,
    });
    const entity = encoder.encode(
      '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><x>&e;</x>',
    );
    await expect(store(entity, 'x.xml', ['application/xml'])).rejects.toMatchObject({
      status: 415,
    });
  });

  it('rejects files above the limit (413)', async () => {
    const big = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    big.set(PDF);
    await expect(store(big, 'gross.pdf')).rejects.toMatchObject({
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
    });
  });

  it('never uses the original name as a path', async () => {
    const ref = await store(PDF, '../../../etc/passwd\u0000.pdf');
    expect(ref.name).toBe('passwd.pdf');
    const [row] = await bed.inWorkspace(bed.workspaces.a, (ctx) =>
      ctx.db.select().from(schema.files).where(eq(schema.files.id, ref.id)),
    );
    expect(row?.storageKey).toMatch(/^[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{32}$/);
  });
});

describe('FilesService.read', () => {
  it('returns the bytes when the hash matches', async () => {
    const ref = await store(PDF, 'beleg.pdf');
    const file = await bed.inWorkspace(bed.workspaces.a, (ctx) => files.read(ctx, ref.id));
    expect(Buffer.from(file.bytes).equals(Buffer.from(PDF))).toBe(true);
  });

  it('detects a file altered on disk', async () => {
    const ref = await store(PDF, 'beleg.pdf');
    const [row] = await bed.inWorkspace(bed.workspaces.a, (ctx) =>
      ctx.db.select().from(schema.files).where(eq(schema.files.id, ref.id)),
    );
    const altered = encoder.encode('%PDF-1.7\n% geaendert\n%%EOF\n'.padEnd(PDF.length, ' '));
    await writeFile(path.join(bed.storageRoot, row?.storageKey ?? ''), altered);
    await expect(
      bed.inWorkspace(bed.workspaces.a, (ctx) => files.read(ctx, ref.id)),
    ).rejects.toMatchObject({ status: 500, code: 'FILE_INTEGRITY_FAILED' });
  });

  it('does not find files of another workspace', async () => {
    const ref = await store(PDF, 'nur-a.pdf');
    await expect(
      bed.inWorkspace(bed.workspaces.b, (ctx) => files.read(ctx, ref.id)),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      bed.inWorkspace(bed.workspaces.a, (ctx) => files.read(ctx, 'kein-uuid')),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('filesystem storage', () => {
  it('makes path escape impossible', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'billjack-storage-'));
    try {
      const storage = createFilesystemStorage(root);
      for (const key of [
        '../x',
        '/etc/passwd',
        'ab/../../x',
        'ab/cd/../../../x',
        'ab\\cd\\x',
        '',
      ]) {
        await expect(storage.put(key, PDF)).rejects.toBeInstanceOf(InvalidStorageKeyError);
        await expect(storage.get(key)).rejects.toBeInstanceOf(InvalidStorageKeyError);
      }
      expect(await readdir(root)).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('never overwrites an existing object and leaves no temporary files', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'billjack-storage-'));
    try {
      const storage = createFilesystemStorage(root);
      const key = 'ab/cd/0123456789abcdef0123456789abcdef';
      await storage.put(key, PDF);
      await expect(storage.put(key, PNG)).rejects.toThrow();
      expect(Buffer.from(await storage.get(key)).equals(Buffer.from(PDF))).toBe(true);
      expect(await readdir(path.join(root, 'ab', 'cd'))).toEqual([
        '0123456789abcdef0123456789abcdef',
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('safe delivery', () => {
  it('sends files as attachment with nosniff and a sandbox CSP', async () => {
    const ref = await store(PDF, 'Rechnung "März".pdf');
    const file = await bed.inWorkspace(bed.workspaces.a, (ctx) => files.read(ctx, ref.id));
    const response = fileResponse(file);
    expect(response.headers.get('Content-Type')).toBe('application/pdf');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(response.headers.get('Content-Security-Policy')).toContain('sandbox');
    expect(response.headers.get('Content-Disposition')).toBe(
      `attachment; filename="Rechnung _M_rz_.pdf"; filename*=UTF-8''Rechnung%20%22M%C3%A4rz%22.pdf`,
    );
    const csv = fileResponse(
      await bed.inWorkspace(bed.workspaces.a, async (ctx) =>
        files.read(
          ctx,
          (
            await files.store(ctx, {
              bytes: CSV,
              originalName: 'u.csv',
              allowedMimeTypes: ['text/csv'],
            })
          ).id,
        ),
      ),
      'inline',
    );
    expect(csv.headers.get('Content-Disposition')).toMatch(/^attachment;/);
  });
});

describe('SecretsService', () => {
  it('binds a secret to the workspace of the ctx', async () => {
    const sealed = await bed.inWorkspace(bed.workspaces.a, (ctx) =>
      secrets.seal(ctx, 'mail_account.smtp', 'erfundenes-passwort'),
    );
    expect(
      await bed.inWorkspace(bed.workspaces.a, (ctx) =>
        secrets.open(ctx, 'mail_account.smtp', sealed),
      ),
    ).toBe('erfundenes-passwort');
    await expect(
      bed.inWorkspace(bed.workspaces.b, (ctx) => secrets.open(ctx, 'mail_account.smtp', sealed)),
    ).rejects.toThrow('Secret could not be opened');
  });
});
