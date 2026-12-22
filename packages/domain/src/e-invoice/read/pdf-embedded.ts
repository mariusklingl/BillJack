// The XML of a hybrid e-invoice (ZUGFeRD / Factur-X, PDF/A-3 with an embedded file) – taken out of
// the PDF without a PDF library and without running anything from it: the embedded files are
// streams marked `/Type /EmbeddedFile`; their bytes are taken as they are or inflated
// (`/FlateDecode`, the only filter accepted), each within a size limit. Whatever does not fit this
// narrow pattern (other filters, encryption, object streams that hide the length) is simply not
// found – the PDF then stays a plain receipt.
import { inflateSync } from 'node:zlib';

export interface EmbeddedXmlLimits {
  /** Embedded files looked at, at most. */
  readonly maxFiles: number;
  /** Bytes of one embedded file after inflating, at most. */
  readonly maxBytes: number;
}

export const EMBEDDED_XML_LIMITS: EmbeddedXmlLimits = { maxFiles: 5, maxBytes: 5 * 1024 * 1024 };

/** How far before `/Type /EmbeddedFile` the object starts, and after it the stream, at most. */
const DICTIONARY_REACH = 4096;

const EMBEDDED_FILE = /\/Type\s*\/EmbeddedFile\b/gu;
const OBJECT_START = /\d+\s+\d+\s+obj\b/gu;
const STREAM_KEYWORD = /stream\r?\n/u;

function isPdf(bytes: Uint8Array): boolean {
  return (
    bytes.length > 8 &&
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 // F
  );
}

/** The dictionary of the object around `index` and where its stream data begins. */
function streamAt(
  text: string,
  index: number,
): { readonly dictionary: string; readonly dataStart: number } | null {
  const before = text.slice(Math.max(0, index - DICTIONARY_REACH), index);
  let objectStart = -1;
  for (const match of before.matchAll(OBJECT_START)) objectStart = match.index;
  if (objectStart < 0) return null;
  const from = Math.max(0, index - DICTIONARY_REACH) + objectStart;
  const after = text.slice(index, index + DICTIONARY_REACH);
  const stream = STREAM_KEYWORD.exec(after);
  if (!stream) return null;
  const dictionaryEnd = index + stream.index;
  const dictionary = text.slice(from, dictionaryEnd);
  // The keyword must close the dictionary (`>> stream`), not stand in a name.
  if (!/>>\s*$/u.test(dictionary)) return null;
  return { dictionary, dataStart: dictionaryEnd + stream[0].length };
}

function filterOf(dictionary: string): 'none' | 'flate' | 'other' {
  const match = /\/Filter\s*(\[[^\]]*\]|\/[A-Za-z0-9]+)/u.exec(dictionary);
  if (!match?.[1]) return 'none';
  const names = match[1].match(/\/[A-Za-z0-9]+/gu) ?? [];
  if (names.length === 1 && names[0] === '/FlateDecode') return 'flate';
  return names.length === 0 ? 'none' : 'other';
}

/** A direct `/Length n`; an indirect one (`n 0 R`) is not followed. */
function lengthOf(dictionary: string): number | null {
  const match = /\/Length\s+(\d{1,9})(?!\s+\d+\s+R)\b/u.exec(dictionary);
  return match?.[1] ? Number(match[1]) : null;
}

function decodeUtf8(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * The XML texts embedded in a PDF, in the order of the file – at most `maxFiles`, each at most
 * `maxBytes`. Anything that is not a readable, UTF-8 encoded XML text is left out.
 */
export function extractEmbeddedXml(
  bytes: Uint8Array,
  limits: EmbeddedXmlLimits = EMBEDDED_XML_LIMITS,
): string[] {
  if (!isPdf(bytes)) return [];
  // One character per byte: offsets in the text are offsets in the bytes.
  const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('latin1');
  const found: string[] = [];
  let looked = 0;
  for (const match of text.matchAll(EMBEDDED_FILE)) {
    if (looked >= limits.maxFiles) break;
    looked += 1;
    const stream = streamAt(text, match.index);
    if (!stream) continue;
    const filter = filterOf(stream.dictionary);
    if (filter === 'other') continue;

    const declared = lengthOf(stream.dictionary);
    const end =
      declared !== null && text.startsWith('endstream', skipEol(text, stream.dataStart + declared))
        ? stream.dataStart + declared
        : text.indexOf('endstream', stream.dataStart);
    if (end < stream.dataStart) continue;
    const raw = bytes.subarray(stream.dataStart, end);

    let content: Uint8Array;
    if (filter === 'flate') {
      try {
        content = inflateSync(raw, { maxOutputLength: limits.maxBytes });
      } catch {
        continue; // broken, encrypted or larger than allowed
      }
    } else {
      if (raw.length > limits.maxBytes) continue;
      content = raw;
    }
    const xml = decodeUtf8(content)?.replace(/^\uFEFF/u, '');
    if (xml !== undefined && /^\s*</u.test(xml)) found.push(xml.trimEnd());
  }
  return found;
}

function skipEol(text: string, index: number): number {
  let position = index;
  while (position < text.length && (text[position] === '\r' || text[position] === '\n')) {
    position += 1;
  }
  return position;
}
