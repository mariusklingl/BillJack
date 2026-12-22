// Reads an archive made by `createZip` (and any plain ZIP without ZIP64 or encryption): the
// central directory, every entry inflated and its CRC-32 checked. It exists to verify an export
// – tests, and the check that a downloaded archive matches its manifest.
//
// An archive is untrusted input: a few kilobytes can claim gigabytes. No entry is inflated beyond
// the size its header declares, and the declared sizes together stay below `maxBytes` – checked
// before anything is inflated.
import { crc32, inflateRawSync } from 'node:zlib';
import { MAX_ARCHIVE_BYTES } from './builder.ts';

export interface ReadZipEntry {
  readonly name: string;
  readonly bytes: Uint8Array;
}

export class ZipReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipReadError';
  }
}

export interface ReadZipOptions {
  /** Upper limit for all entries together, inflated. Default: what an export may weigh. */
  readonly maxBytes?: number;
}

function inflate(body: Buffer, size: number, name: string): Buffer {
  try {
    // One byte more than declared would already be a lie; zlib refuses to go beyond the limit.
    return inflateRawSync(body, { maxOutputLength: Math.max(size, 1) });
  } catch {
    throw new ZipReadError(`Entry "${name}" cannot be inflated to its declared size`);
  }
}

export function readZip(archive: Uint8Array, options: ReadZipOptions = {}): ReadZipEntry[] {
  const maxBytes = options.maxBytes ?? MAX_ARCHIVE_BYTES;
  let declared = 0;
  const buffer = Buffer.from(archive.buffer, archive.byteOffset, archive.byteLength);
  let end = -1;
  for (let at = buffer.length - 22; at >= Math.max(0, buffer.length - 22 - 0xffff); at -= 1) {
    if (buffer.readUInt32LE(at) === 0x06054b50) {
      end = at;
      break;
    }
  }
  if (end < 0) throw new ZipReadError('No end of central directory');
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const entries: ReadZipEntry[] = [];
  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) throw new ZipReadError('Bad central header');
    const method = buffer.readUInt16LE(at + 10);
    const checksum = buffer.readUInt32LE(at + 16);
    const compressed = buffer.readUInt32LE(at + 20);
    const size = buffer.readUInt32LE(at + 24);
    const nameLength = buffer.readUInt16LE(at + 28);
    const extraLength = buffer.readUInt16LE(at + 30);
    const commentLength = buffer.readUInt16LE(at + 32);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLength);
    at += 46 + nameLength + extraLength + commentLength;

    if (buffer.readUInt32LE(local) !== 0x04034b50) throw new ZipReadError('Bad local header');
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const body = buffer.subarray(start, start + compressed);
    if (method !== 0 && method !== 8)
      throw new ZipReadError(`Unsupported method ${String(method)}`);
    declared += size;
    if (declared > maxBytes) throw new ZipReadError('The archive is larger than allowed');
    const data = method === 0 ? body : inflate(body, size, name);
    if (data.length !== size || crc32(data) !== checksum) {
      throw new ZipReadError(`Entry "${name}" does not match its checksum`);
    }
    entries.push({ name, bytes: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) });
  }
  return entries;
}
