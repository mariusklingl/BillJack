// What kind of bank file an upload is, judged by its content – never by its name (BNK-08).
// Nothing here parses the whole file; it looks at the first bytes and the root element only.

/** The local file header, the end of an empty archive and a spanned archive of a ZIP file. */
const ZIP_SIGNATURES: readonly (readonly number[])[] = [
  [0x50, 0x4b, 0x03, 0x04],
  [0x50, 0x4b, 0x05, 0x06],
  [0x50, 0x4b, 0x07, 0x08],
];

/** True for a ZIP archive (banks often pack statements); recognized by its signature. */
export function isZipArchive(bytes: Uint8Array): boolean {
  return ZIP_SIGNATURES.some((signature) =>
    signature.every((byte, index) => bytes[index] === byte),
  );
}

/** The camt.053 versions BillJack reads (ISO 20022, bank-to-customer statement). */
export const CAMT053_VERSIONS = ['camt.053.001.02', 'camt.053.001.04', 'camt.053.001.08'] as const;
export type Camt053Version = (typeof CAMT053_VERSIONS)[number];

export type SniffedFile =
  /** Does not begin like markup: a CSV file, or something else that is not XML. */
  | { readonly kind: 'text' }
  /** A camt.053 statement; `version` is `null` when BillJack does not know the version. */
  | { readonly kind: 'camt053'; readonly version: Camt053Version | null }
  /** Some other XML (or markup) document. */
  | { readonly kind: 'xml' };

const BOM = '\uFEFF';
const CAMT053_NAMESPACE = /^urn:iso:std:iso:20022:tech:xsd:(camt\.053\.\d{3}\.\d{2})$/u;
const ROOT_TAG = /^<([A-Za-z_][\w.-]*:)?([A-Za-z_][\w.-]*)([^>]*)>/u;
const ATTRIBUTE = /([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu;

/** Skips the XML declaration, processing instructions, comments and white space. */
function skipProlog(text: string): string {
  let rest = text.startsWith(BOM) ? text.slice(1) : text;
  for (let guard = 0; guard < 1000; guard += 1) {
    rest = rest.trimStart();
    if (rest.startsWith('<?')) {
      const end = rest.indexOf('?>');
      if (end < 0) return '';
      rest = rest.slice(end + 2);
    } else if (rest.startsWith('<!--')) {
      const end = rest.indexOf('-->');
      if (end < 0) return '';
      rest = rest.slice(end + 3);
    } else {
      return rest;
    }
  }
  return rest;
}

/** The namespace of the root element decides; the file name never does. */
export function sniffBankFile(text: string): SniffedFile {
  const rest = skipProlog(text);
  if (!rest.startsWith('<')) return { kind: 'text' };
  const root = ROOT_TAG.exec(rest.slice(0, 4096));
  if (!root) return { kind: 'xml' };
  const prefix = root[1]?.slice(0, -1) ?? null;
  const wanted = prefix === null ? 'xmlns' : `xmlns:${prefix}`;
  let namespace: string | null = null;
  for (const match of (root[3] ?? '').matchAll(ATTRIBUTE)) {
    if (match[1] === wanted) namespace = match[2] ?? match[3] ?? null;
  }
  const camt = namespace === null ? null : CAMT053_NAMESPACE.exec(namespace.trim());
  if (root[2] !== 'Document' || !camt) return { kind: 'xml' };
  const version = CAMT053_VERSIONS.find((known) => known === camt[1]) ?? null;
  return { kind: 'camt053', version };
}
