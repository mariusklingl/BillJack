import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createZip, ZIP_MAX_ENTRIES, ZipError, zipNameProblem } from './zip.ts';
import { readZip, ZipReadError } from './zip-reader.ts';

const AT = new Date('2027-03-04T05:06:08.000Z');
const text = (value: string) => new TextEncoder().encode(value);

describe('zip writer', () => {
  it('round-trips entries, also empty ones, umlauts in names and incompressible bytes', () => {
    const noise = new Uint8Array(2000).map((_, index) => (index * 7919) % 251);
    const archive = createZip(
      [
        { name: 'daten/kontakte.csv', bytes: text('a;b\r\n'.repeat(500)) },
        { name: 'leer.txt', bytes: new Uint8Array() },
        { name: 'dateien/Büro-Übersicht.txt', bytes: text('ä') },
        { name: 'zufall.bin', bytes: noise },
      ],
      AT,
    );
    const entries = readZip(archive);
    expect(entries.map((entry) => entry.name)).toEqual([
      'daten/kontakte.csv',
      'leer.txt',
      'dateien/Büro-Übersicht.txt',
      'zufall.bin',
    ]);
    expect(Buffer.from(entries[0]?.bytes ?? []).toString()).toBe('a;b\r\n'.repeat(500));
    expect(entries[1]?.bytes.length).toBe(0);
    expect(Buffer.from(entries[2]?.bytes ?? []).toString()).toBe('ä');
    expect([...(entries[3]?.bytes ?? [])]).toEqual([...noise]);
  });

  it('makes an archive a standard tool accepts', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'billjack-zip-'));
    try {
      const file = path.join(folder, 'export.zip');
      writeFileSync(
        file,
        createZip(
          [
            { name: 'a/b.txt', bytes: text('hello '.repeat(100)) },
            { name: 'c.txt', bytes: text('x') },
          ],
          AT,
        ),
      );
      let output: string;
      try {
        output = execFileSync('unzip', ['-t', file], { encoding: 'utf8' });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; // no unzip here
        throw error;
      }
      expect(output).toContain('No errors detected');
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('refuses names that could leave the folder, duplicates and too many entries', () => {
    for (const name of [
      '../x',
      'a/../b',
      '/abs',
      'a\\b',
      'C:x',
      'a//b',
      '',
      'a/',
      'a\u0000b',
      './x',
    ]) {
      expect(zipNameProblem(name), name).not.toBeNull();
      expect(() => createZip([{ name, bytes: text('x') }], AT)).toThrow(ZipError);
    }
    expect(() =>
      createZip(
        [
          { name: 'a.txt', bytes: text('1') },
          { name: 'a.txt', bytes: text('2') },
        ],
        AT,
      ),
    ).toThrow(expect.objectContaining({ reason: 'duplicate' }));
    const many = Array.from({ length: ZIP_MAX_ENTRIES + 1 }, (_, index) => ({
      name: `f${String(index)}`,
      bytes: new Uint8Array(),
    }));
    expect(() => createZip(many, AT)).toThrow(expect.objectContaining({ reason: 'too_many' }));
  });

  it('detects a damaged entry', () => {
    const archive = createZip([{ name: 'a.txt', bytes: text('hello world') }], AT);
    const damaged = new Uint8Array(archive);
    damaged[40] = (damaged[40] ?? 0) ^ 0xff;
    expect(() => readZip(damaged)).toThrow();
  });

  it('refuses an archive whose entries together are larger than allowed', () => {
    // A megabyte of zeros shrinks to about a kilobyte – the classic of a zip bomb.
    const archive = createZip([{ name: 'zeros.bin', bytes: new Uint8Array(1_000_000) }], AT);
    expect(archive.byteLength).toBeLessThan(10_000);
    expect(readZip(archive, { maxBytes: 1_000_000 })).toHaveLength(1);
    expect(() => readZip(archive, { maxBytes: 999_999 })).toThrow(ZipReadError);
  });

  it('never inflates an entry beyond the size its header declares', () => {
    const archive = createZip([{ name: 'zeros.bin', bytes: new Uint8Array(1_000_000) }], AT);
    const lying = Buffer.from(archive);
    // The central header (signature PK\x01\x02) holds the uncompressed size at offset 24.
    const central = lying.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    expect(central).toBeGreaterThan(0);
    lying.writeUInt32LE(100, central + 24);
    expect(() => readZip(new Uint8Array(lying), { maxBytes: 1_000 })).toThrow(
      /cannot be inflated to its declared size/,
    );
  });
});
