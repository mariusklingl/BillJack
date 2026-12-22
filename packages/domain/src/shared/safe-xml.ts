// Reading XML from outside as plain data (CAMT.053 bank statements, e-invoices): no document type
// declarations at all (no entity expansion, no external entities – XXE), the parser never expands
// entities itself, only the five predefined ones and character references are resolved, nesting
// is limited, and every element is read as a list so one and several occurrences look the same.
// Nothing from the file is run, used as a path or logged.
import { XMLParser, XMLValidator } from 'fast-xml-parser';

export type XmlNode = Readonly<Record<string, unknown>>;

export const isXmlNode = (value: unknown): value is XmlNode =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A document type or entity declaration: such a file is refused before it is parsed. */
export function hasXmlDeclarations(text: string): boolean {
  return /<!DOCTYPE|<!ENTITY/iu.test(text);
}

const PREDEFINED: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};
const ENTITY = /&(?:(amp|lt|gt|quot|apos)|#([0-9]{1,7})|#x([0-9a-fA-F]{1,6}));/gu;

/** Resolves the predefined entities and character references; anything else stays as written. */
export function decodeXmlText(text: string): string {
  return text.replace(ENTITY, (whole, name?: string, decimal?: string, hex?: string) => {
    if (name) return PREDEFINED[name] ?? whole;
    const code = decimal ? Number(decimal) : Number.parseInt(hex ?? '', 16);
    const allowed =
      code === 0x9 ||
      code === 0xa ||
      code === 0xd ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd) ||
      (code >= 0x10000 && code <= 0x10ffff);
    return allowed ? String.fromCodePoint(code) : '\uFFFD';
  });
}

/** True when the text is well-formed XML (a leading byte order mark is ignored). */
export function isWellFormedXml(text: string): boolean {
  return XMLValidator.validate(text.startsWith('\uFEFF') ? text.slice(1) : text) === true;
}

/**
 * Parses well-formed XML into nodes: namespace prefixes removed, attributes as `@name`, every
 * element a list, values as written (never converted to numbers). Throws when nested deeper than
 * `maxDepth` or when a name could pollute objects – callers treat that as "not readable".
 * Declarations must have been refused before (`hasXmlDeclarations`).
 */
export function parseXmlSafely(text: string, maxDepth: number): unknown {
  const parser = new XMLParser({
    // Entities are never expanded by the parser; the predefined ones are resolved by the reader.
    processEntities: false,
    htmlEntities: false,
    removeNSPrefix: true,
    ignoreAttributes: false,
    attributeNamePrefix: '@',
    cdataPropName: '#cdata',
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: true,
    ignoreDeclaration: true,
    ignorePiTags: true,
    maxNestedTags: maxDepth,
    // Every element is a list, so one and several occurrences read the same way.
    isArray: (_name, _path, _leaf, isAttribute) => !isAttribute,
  });
  return parser.parse(text);
}

export const childrenOf = (node: unknown, name: string): unknown[] => {
  if (!isXmlNode(node)) return [];
  const value = node[name];
  return Array.isArray(value) ? value : [];
};

/** The first element along the path. */
export function xmlAt(node: unknown, ...path: readonly string[]): unknown {
  let current: unknown = node;
  for (const name of path) {
    current = childrenOf(current, name)[0];
    if (current === undefined) return undefined;
  }
  return current;
}

/** All elements along the path (every occurrence on every level). */
export function xmlAll(node: unknown, ...path: readonly string[]): unknown[] {
  let level: unknown[] = [node];
  for (const name of path) level = level.flatMap((item) => childrenOf(item, name));
  return level;
}

/** The text of an element as written (entities resolved, CDATA appended); `null` without text. */
export function rawTextOf(node: unknown): string | null {
  if (typeof node === 'string') return decodeXmlText(node);
  if (!isXmlNode(node)) return null;
  const parts: string[] = [];
  const text = node['#text'];
  if (typeof text === 'string') parts.push(decodeXmlText(text));
  for (const cdata of Array.isArray(node['#cdata']) ? node['#cdata'] : [node['#cdata']]) {
    if (typeof cdata === 'string') parts.push(cdata);
  }
  return parts.length === 0 ? null : parts.join('');
}

/** The text of an element, white space collapsed; `null` when missing or empty. */
export function textOf(node: unknown): string | null {
  const raw = rawTextOf(node);
  if (raw === null) return null;
  const collapsed = raw.replace(/\s+/gu, ' ').trim();
  return collapsed === '' ? null : collapsed;
}

export const xmlTextAt = (node: unknown, ...path: readonly string[]): string | null =>
  textOf(xmlAt(node, ...path));

export function attributeOf(node: unknown, name: string): string | null {
  if (!isXmlNode(node)) return null;
  const value = node[`@${name}`];
  return typeof value === 'string' ? decodeXmlText(value).trim() : null;
}
