// The logo: validated and measured here so a broken file fails loudly instead of giving half a PDF.
import { MAX_LOGO_PIXELS, MAX_LOGO_SIDE_PX } from '@billjack/contracts';
import { jpegSize, pngSize } from '@billjack/domain';
import type { DocumentAssets } from './contract.ts';
import { LOGO_BOX_MM, mm } from './geometry.ts';

export interface PreparedLogo {
  data: Buffer;
  format: 'png' | 'jpg';
  widthPt: number;
  heightPt: number;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Walks the chunks: every length and checksum must fit, IDAT must exist, IEND must close the file. */
function pngIsComplete(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  let hasData = false;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset);
    const end = offset + 12 + length;
    if (end > bytes.length) return false;
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (crc32(bytes.subarray(offset + 4, end - 4)) !== view.getUint32(end - 4)) return false;
    if (type === 'IDAT') hasData = true;
    if (type === 'IEND') return hasData && end === bytes.length;
    offset = end;
  }
  return false;
}

function jpegIsComplete(bytes: Uint8Array): boolean {
  let end = bytes.length;
  while (end > 2 && bytes[end - 1] === 0) end -= 1;
  return bytes[end - 2] === 0xff && bytes[end - 1] === 0xd9;
}

/** `null` without a logo. Throws when the bytes are no PNG/JPEG of the stated type. */
export function prepareLogo(assets: DocumentAssets | undefined): PreparedLogo | null {
  const logo = assets?.logo ?? null;
  if (logo === null) return null;
  const size = logo.mime === 'image/png' ? pngSize(logo.bytes) : jpegSize(logo.bytes);
  const complete =
    logo.mime === 'image/png' ? pngIsComplete(logo.bytes) : jpegIsComplete(logo.bytes);
  if (size === null || !complete || size.width < 1 || size.height < 1) {
    throw new Error(`The logo is not a valid ${logo.mime} image`);
  }
  // The PDF library decodes a PNG with an alpha channel in full, in this process: a small file
  // can unpack to gigabytes. The upload refuses such a picture; this is the second line.
  if (
    size.width > MAX_LOGO_SIDE_PX ||
    size.height > MAX_LOGO_SIDE_PX ||
    size.width * size.height > MAX_LOGO_PIXELS
  ) {
    throw new Error('The logo has too many pixels');
  }
  // Fit into the box, keep the aspect ratio, never enlarge beyond the box.
  const scale = Math.min(
    mm(LOGO_BOX_MM.widthMm) / size.width,
    mm(LOGO_BOX_MM.heightMm) / size.height,
  );
  return {
    data: Buffer.from(logo.bytes),
    format: logo.mime === 'image/png' ? 'png' : 'jpg',
    widthPt: size.width * scale,
    heightPt: size.height * scale,
  };
}
