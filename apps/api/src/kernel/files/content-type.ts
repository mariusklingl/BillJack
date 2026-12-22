// Detects the type of an upload from its content (docs/security.md §6) – never from the
// file name or the Content-Type header. PDF, PNG and JPEG are recognised by their signature.
// XML and CSV have no signature; they are accepted only when the caller explicitly allows them
// and the content is plausible text of that kind (no markup posing as CSV, no DTD in XML).
import { ALLOWED_UPLOAD_MIME_TYPES } from '@billjack/contracts';
import { fileTypeFromBuffer } from 'file-type';

const BINARY_TYPES: ReadonlySet<string> = new Set(['application/pdf', 'image/png', 'image/jpeg']);
const XML = 'application/xml';
const CSV = 'text/csv';
const ZIP = 'application/zip';

/** Binary types are allowed by default; text types only when the caller names them. */
export const DEFAULT_ALLOWED_TYPES: readonly string[] = [...BINARY_TYPES];

// Control characters other than tab, line feed, form feed and carriage return.
// eslint-disable-next-line no-control-regex -- the point is to find control characters
const CONTROL = /[\u0000-\u0008\u000b\u000e-\u001f\u007f]/u;
const ACTIVE_MARKUP = /<\s*(script|html|body|iframe|svg|object|embed)\b|<!doctype/iu;

function decode(bytes: Uint8Array, encoding: 'utf-8' | 'windows-1252'): string | null {
  try {
    return new TextDecoder(encoding, { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return null;
  }
}

function looksLikeXml(text: string): boolean {
  const start = text.trimStart();
  if (!/^<(\?xml\s|[A-Za-z_])/u.test(start)) return false;
  // No document type declarations at all: they enable entity expansion and external entities.
  if (/<!DOCTYPE|<!ENTITY/iu.test(text)) return false;
  return !ACTIVE_MARKUP.test(text);
}

/**
 * A table of text. A file that begins like a markup document is refused; what stands inside a
 * cell is not judged: the text of a bank line is written by whoever sent the money, and a payer
 * who types `<script>` into a payment reference must not make the whole statement unimportable.
 * A CSV file is harmless as a file – it is only ever delivered as an attachment with its own
 * type, `nosniff` and a sandboxing policy (`delivery.ts`) – and its cells are shown as text.
 */
function looksLikeCsv(text: string): boolean {
  const start = text.trimStart();
  if (start.length === 0 || start.startsWith('<')) return false;
  return text.includes('\n') || text.includes(';') || text.includes(',');
}

/** The allowed types of one upload: the caller's list, never wider than the global list. */
export function allowedTypes(requested: readonly string[] | undefined): readonly string[] {
  const global: readonly string[] = ALLOWED_UPLOAD_MIME_TYPES;
  return (requested ?? DEFAULT_ALLOWED_TYPES).filter((type) => global.includes(type));
}

/** The detected media type, or `null` when the content is not one of the allowed types. */
export async function detectContentType(
  bytes: Uint8Array,
  allowed: readonly string[],
): Promise<string | null> {
  if (bytes.length === 0) return null;
  const detected = await fileTypeFromBuffer(bytes);
  if (detected && BINARY_TYPES.has(detected.mime)) {
    return allowed.includes(detected.mime) ? detected.mime : null;
  }
  // A ZIP archive is only what BillJack packs itself; the caller has to name it.
  if (detected?.mime === ZIP) return allowed.includes(ZIP) ? ZIP : null;
  if (detected && detected.mime !== XML) return null; // some other binary format

  const utf8 = decode(bytes, 'utf-8');
  if (allowed.includes(XML) && utf8 !== null && !CONTROL.test(utf8) && looksLikeXml(utf8)) {
    return XML;
  }
  if (allowed.includes(CSV)) {
    // Bank exports are often Windows-1252; both encodings are plain text.
    const text = utf8 ?? decode(bytes, 'windows-1252');
    if (text !== null && !CONTROL.test(text) && looksLikeCsv(text)) return CSV;
  }
  return null;
}
