// Which parts of a mail are attachments worth taking – decided from the MIME structure the IMAP
// server reports (BODYSTRUCTURE), before a single byte of content is downloaded. The structure is
// data from outside: depth and number of attachments are limited, names and types are cleaned,
// archives are never unpacked, and the declared type only pre-selects – what a file really is the
// kernel decides from its content when it is stored (`files.store`).
import {
  INBOX_FILE_NAME_MAX,
  INBOX_MAX_ATTACHMENTS_PER_MAIL,
  INBOX_SUBJECT_MAX,
  MAX_UPLOAD_BYTES,
  type InboxSkipReason,
} from '@billjack/contracts';

/** A node of the MIME structure – the shape imapflow reports (`MessageStructureObject`). */
export interface MimeNode {
  readonly part?: string | undefined;
  readonly type: string;
  readonly parameters?: Readonly<Record<string, string>> | undefined;
  readonly id?: string | undefined;
  readonly encoding?: string | undefined;
  readonly size?: number | undefined;
  readonly disposition?: string | undefined;
  readonly dispositionParameters?: Readonly<Record<string, string>> | undefined;
  readonly childNodes?: readonly MimeNode[] | undefined;
}

export interface AttachmentPlan {
  /** Position in the mail, from 1. */
  readonly position: number;
  /** The IMAP part number to download; `null` when skipped before downloading. */
  readonly part: string | null;
  readonly name: string;
  readonly declaredType: string;
  /** Bytes as the server reports them (encoded). */
  readonly size: number;
  /** Why it is not downloaded; `null`: download it. */
  readonly skip: InboxSkipReason | null;
}

export interface StructureLimits {
  /** Nesting of multiparts and attached mails read at most. */
  readonly maxDepth: number;
  readonly maxAttachments: number;
  readonly maxBytes: number;
}

export const STRUCTURE_LIMITS: StructureLimits = {
  maxDepth: 8,
  maxAttachments: INBOX_MAX_ATTACHMENTS_PER_MAIL,
  maxBytes: MAX_UPLOAD_BYTES,
};

/** Nodes of one structure looked at, at most – a mail of thousands of parts is not walked. */
const MAX_NODES = 500;

const ARCHIVE_TYPES: ReadonlySet<string> = new Set([
  'application/zip',
  'application/x-zip-compressed',
  'application/x-7z-compressed',
  'application/x-rar-compressed',
  'application/vnd.rar',
  'application/gzip',
  'application/x-gzip',
  'application/x-tar',
  'application/x-bzip2',
]);
const ARCHIVE_EXTENSIONS = /\.(zip|7z|rar|gz|tgz|tar|bz2|xz)$/iu;

const SUPPORTED_TYPES: ReadonlySet<string> = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'application/xml',
  'text/xml',
]);
const SUPPORTED_EXTENSIONS = /\.(pdf|png|jpe?g|xml)$/iu;
/** Types a mail program writes when it does not know better – judged by the name then. */
const GENERIC_TYPES: ReadonlySet<string> = new Set([
  'application/octet-stream',
  'application/x-download',
  'application/force-download',
]);
/** Types that are a body even without a disposition. */
const ALWAYS_ATTACHMENT_TYPES: ReadonlySet<string> = new Set([
  'application/pdf',
  'application/xml',
  'text/xml',
]);

const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,60}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,60}$/u;

/** A media type as declared, lower case; anything odd becomes `application/octet-stream`. */
export function cleanMediaType(type: string | undefined): string {
  const value = (type ?? '').trim().toLowerCase();
  return MEDIA_TYPE.test(value) ? value : 'application/octet-stream';
}

/**
 * A file name as it may be kept and shown: no control characters, no path separators, at most
 * `INBOX_FILE_NAME_MAX` characters; `Anhang` when nothing is left.
 */
export function cleanFileName(name: string | null | undefined): string {
  const clean = (name ?? '')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/[/\\]+/gu, '_')
    .replace(/\s+/gu, ' ')
    .trim();
  if (clean === '' || clean === '.' || clean === '..') return 'Anhang';
  return clean.length > INBOX_FILE_NAME_MAX ? clean.slice(0, INBOX_FILE_NAME_MAX).trimEnd() : clean;
}

/** The subject as kept: one line, at most `INBOX_SUBJECT_MAX` characters; `null` when empty. */
export function cleanSubject(subject: string | null | undefined): string | null {
  const clean = (subject ?? '')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  if (clean === '') return null;
  return clean.length > INBOX_SUBJECT_MAX ? clean.slice(0, INBOX_SUBJECT_MAX).trimEnd() : clean;
}

/** A sender address, lower case; `null` when it does not look like one. */
export function cleanAddress(address: string | null | undefined): string | null {
  const value = (address ?? '').trim().toLowerCase();
  return value.length <= 254 && /^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+$/u.test(value) ? value : null;
}

/** A `Message-ID` without angle brackets; `null` when missing or odd. */
export function cleanMessageId(messageId: string | null | undefined): string | null {
  const value = (messageId ?? '').trim().replace(/^<+/u, '').replace(/>+$/u, '');
  return value.length >= 1 && value.length <= 300 && !/[\s\p{Cc}]/u.test(value) ? value : null;
}

/** Decoded bytes are at most this many for an encoded size (base64 is 4 characters per 3 bytes). */
export function decodedSizeOf(node: MimeNode): number {
  const size = Math.max(0, Math.trunc(node.size ?? 0));
  return (node.encoding ?? '').toLowerCase() === 'base64' ? Math.floor((size * 3) / 4) : size;
}

function nameOf(node: MimeNode): string | null {
  const name = node.dispositionParameters?.['filename'] ?? node.parameters?.['name'];
  return name === undefined || name.trim() === '' ? null : name;
}

/** A leaf part that is meant as an attachment (not the text of the mail, not an inline logo). */
function isAttachment(node: MimeNode, type: string): boolean {
  const disposition = (node.disposition ?? '').toLowerCase();
  if (disposition === 'attachment') return true;
  // A picture or file referenced from the HTML text (Content-ID) is part of the text.
  if (node.id !== undefined && node.id !== '') return false;
  return nameOf(node) !== null || ALWAYS_ATTACHMENT_TYPES.has(type);
}

function skipReasonOf(node: MimeNode, type: string, name: string, limits: StructureLimits) {
  if (ARCHIVE_TYPES.has(type) || ARCHIVE_EXTENSIONS.test(name)) return 'archive' as const;
  const supported =
    SUPPORTED_TYPES.has(type) || (GENERIC_TYPES.has(type) && SUPPORTED_EXTENSIONS.test(name));
  if (!supported) return 'type_not_supported' as const;
  if ((node.size ?? 0) <= 0) return 'empty' as const;
  if (decodedSizeOf(node) > limits.maxBytes) return 'too_large' as const;
  return null;
}

/**
 * The attachments of a mail in their order, each with the part to download or the reason it is
 * skipped. Mails attached to the mail are read too (forwarded invoices), within `maxDepth`;
 * whatever lies deeper is one skipped entry. Beyond `maxAttachments` everything is skipped.
 */
export function planAttachments(
  root: MimeNode | null,
  limits: StructureLimits = STRUCTURE_LIMITS,
): AttachmentPlan[] {
  const found: Omit<AttachmentPlan, 'position'>[] = [];
  let tooDeep = false;
  let visited = 0;

  const walk = (node: MimeNode, depth: number): void => {
    visited += 1;
    if (visited > MAX_NODES) return;
    if (depth > limits.maxDepth) {
      tooDeep = true;
      return;
    }
    const type = cleanMediaType(node.type);
    const children = node.childNodes ?? [];
    if (type.startsWith('multipart/') || type === 'message/rfc822') {
      for (const child of children) walk(child, depth + 1);
      return;
    }
    if (!isAttachment(node, type)) return;
    const name = cleanFileName(nameOf(node));
    const skip = node.part === undefined ? 'empty' : skipReasonOf(node, type, name, limits);
    found.push({
      part: skip === null ? (node.part ?? null) : null,
      name,
      declaredType: type,
      size: Math.max(0, Math.trunc(node.size ?? 0)),
      skip,
    });
  };

  if (root !== null) walk(root, 0);
  if (tooDeep) {
    found.push({
      part: null,
      name: 'Verschachtelter Teil',
      declaredType: 'message/rfc822',
      size: 0,
      skip: 'too_deep',
    });
  }
  // Beyond the limit: listed as skipped, but not endlessly.
  return found
    .slice(0, limits.maxAttachments * 2)
    .map((entry, index) =>
      index < limits.maxAttachments
        ? { ...entry, position: index + 1 }
        : { ...entry, position: index + 1, part: null, skip: 'too_many_attachments' },
    );
}
