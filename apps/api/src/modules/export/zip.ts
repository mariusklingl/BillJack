// A small ZIP writer for the export – no dependency. Entries are "deflate"
// compressed (or "stored" when that does not help), each with its CRC-32; names are UTF-8.
// Not supported on purpose: ZIP64 (an archive above 4 GiB or with more than 65 535 entries is
// refused – the export is for a freelancer's books), encryption, streaming. A name that could
// leave the folder it is unpacked into is refused before anything is written.
import { crc32, deflateRawSync } from 'node:zlib';

export const ZIP_MAX_ENTRIES = 65_535;
export const ZIP_MAX_BYTES = 0xffff_fff0;

export class ZipError extends Error {
  readonly reason: 'name' | 'duplicate' | 'too_many' | 'too_large';
  constructor(reason: ZipError['reason'], message: string) {
    super(message);
    this.name = 'ZipError';
    this.reason = reason;
  }
}

export interface ZipEntry {
  /** `folder/name.ext`: relative, forward slashes, no `..`, no control characters. */
  readonly name: string;
  readonly bytes: Uint8Array;
}

/** Why a name is refused, or `null`. */
export function zipNameProblem(name: string): string | null {
  if (name.length === 0 || Buffer.byteLength(name, 'utf8') > 400) return 'length';
  if (name.startsWith('/') || name.endsWith('/') || name.includes('\\')) return 'path';
  // eslint-disable-next-line no-control-regex -- the point is to find control characters
  if (/[\u0000-\u001f\u007f]/u.test(name)) return 'control';
  if (/^[A-Za-z]:/u.test(name)) return 'drive';
  if (name.split('/').some((part) => part === '' || part === '.' || part === '..')) return 'path';
  return null;
}

/** MS-DOS date and time of an instant (UTC), from 1980 on. */
function dosDateTime(at: Date): { date: number; time: number } {
  const year = Math.max(1980, at.getUTCFullYear());
  return {
    date: ((year - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate(),
    time: (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | (at.getUTCSeconds() >> 1),
  };
}

/** Builds the archive in memory. */
export function createZip(entries: readonly ZipEntry[], at: Date): Uint8Array {
  if (entries.length > ZIP_MAX_ENTRIES) throw new ZipError('too_many', 'Too many entries');
  const { date, time } = dosDateTime(at);
  const seen = new Set<string>();
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const problem = zipNameProblem(entry.name);
    if (problem !== null) throw new ZipError('name', `Refused entry name (${problem})`);
    if (seen.has(entry.name)) throw new ZipError('duplicate', 'Duplicate entry name');
    seen.add(entry.name);

    const data = Buffer.from(entry.bytes.buffer, entry.bytes.byteOffset, entry.bytes.byteLength);
    const deflated = deflateRawSync(data, { level: 6 });
    const stored = deflated.length >= data.length;
    const body = stored ? data : deflated;
    const method = stored ? 0 : 8;
    const checksum = crc32(data);
    const name = Buffer.from(entry.name, 'utf8');

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // flags: names are UTF-8
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);

    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(0x031e, 4); // made by: Unix, 3.0
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(0x0800, 8);
    header.writeUInt16LE(method, 10);
    header.writeUInt16LE(time, 12);
    header.writeUInt16LE(date, 14);
    header.writeUInt32LE(checksum, 16);
    header.writeUInt32LE(body.length, 20);
    header.writeUInt32LE(data.length, 24);
    header.writeUInt16LE(name.length, 28);
    header.writeUInt32LE((0o100644 << 16) >>> 0, 38); // regular file, rw-r--r--
    header.writeUInt32LE(offset, 42);

    parts.push(local, name, body);
    central.push(header, name);
    offset += local.length + name.length + body.length;
    if (offset > ZIP_MAX_BYTES) throw new ZipError('too_large', 'The archive is too large');
  }

  const directory = Buffer.concat(central);
  if (offset + directory.length + 22 > ZIP_MAX_BYTES) {
    throw new ZipError('too_large', 'The archive is too large');
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  const archive = Buffer.concat([...parts, directory, end]);
  return new Uint8Array(archive.buffer, archive.byteOffset, archive.byteLength);
}
