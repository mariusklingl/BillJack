// Made-up logos for tests and samples: a coloured badge with a bar, 160 × 48 pixels.
import { deflateSync } from 'node:zlib';
import type { DocumentAssets } from '../contract.ts';
import { JPEG_LOGO_BASE64 } from './logo-jpeg.ts';

const WIDTH = 160;
const HEIGHT = 48;

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** A valid PNG (RGB, 8 bit): teal badge on the left, two bars on the right. */
export function makePng(): Uint8Array {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(WIDTH, 0);
  header.writeUInt32BE(HEIGHT, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows: Buffer[] = [];
  for (let y = 0; y < HEIGHT; y += 1) {
    const row = Buffer.alloc(1 + WIDTH * 3);
    for (let x = 0; x < WIDTH; x += 1) {
      const badge = x < 48;
      const bar = x >= 60 && ((y >= 10 && y < 22 && x < 150) || (y >= 28 && y < 38 && x < 110));
      const [r, g, b] = badge ? [31, 74, 92] : bar ? [120, 160, 172] : [255, 255, 255];
      row.set([r, g, b], 1 + x * 3);
    }
    rows.push(row);
  }
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(Buffer.concat(rows), { level: 9 })),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

export function makeJpeg(): Uint8Array {
  return new Uint8Array(Buffer.from(JPEG_LOGO_BASE64, 'base64'));
}

export const pngLogo: NonNullable<DocumentAssets['logo']> = { bytes: makePng(), mime: 'image/png' };
export const jpegLogo: NonNullable<DocumentAssets['logo']> = {
  bytes: makeJpeg(),
  mime: 'image/jpeg',
};
