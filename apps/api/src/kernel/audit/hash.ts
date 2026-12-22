// Hash chain of the audit log (R-GOBD-01/02, docs/security.md §7). Pure functions, so the
// chain can be verified by anyone with the rows – also outside BillJack.
//
//   hash = sha256_hex(prev_hash + "\n" + canonicalJson(entry))
//
// `canonicalJson`: object keys sorted recursively (by UTF-16 code units), no whitespace,
// `undefined` members left out, arrays in order. The first `prev_hash` is 64 zeros.
import { createHash } from 'node:crypto';

export const GENESIS_HASH = '0'.repeat(64);

/** The hashed content of one entry; `null` stands for every missing value. */
export interface AuditHashInput {
  readonly workspaceId: string;
  readonly seq: number;
  /** ISO 8601 in UTC with milliseconds, e.g. `2027-03-05T09:30:00.000Z`. */
  readonly occurredAt: string;
  readonly actorKind: string;
  readonly actorId: string | null;
  readonly actorLabel: string | null;
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly summary: string;
  readonly diff: unknown;
  readonly requestId: string | null;
  readonly eventId: string;
}

export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return JSON.stringify(value);
    case 'number':
      if (!Number.isFinite(value)) throw new TypeError('canonicalJson: non-finite number');
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) {
        return `[${value.map((item: unknown) => (item === undefined ? 'null' : canonicalJson(item))).join(',')}]`;
      }
      const members = Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`);
      return `{${members.join(',')}}`;
    }
    default:
      throw new TypeError(`canonicalJson: unsupported type ${typeof value}`);
  }
}

export function auditEntryHash(prevHash: string, entry: AuditHashInput): string {
  const content: Record<keyof AuditHashInput, unknown> = {
    workspaceId: entry.workspaceId,
    seq: entry.seq,
    occurredAt: entry.occurredAt,
    actorKind: entry.actorKind,
    actorId: entry.actorId,
    actorLabel: entry.actorLabel,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    summary: entry.summary,
    diff: entry.diff ?? null,
    requestId: entry.requestId,
    eventId: entry.eventId,
  };
  return createHash('sha256')
    .update(`${prevHash}\n${canonicalJson(content)}`, 'utf8')
    .digest('hex');
}
