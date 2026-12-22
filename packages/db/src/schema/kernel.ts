// Kernel tables every module builds on: files, number sequences, events, audit log,
// idempotency keys, security events. Identity tables live in ./identity.ts.
// 🔒 = protected against UPDATE/DELETE by triggers (migration 0002_kernel_guards).
import { ACTOR_KINDS, NUMBER_SEQUENCE_TYPES } from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  createdAt,
  id,
  instant,
  tenantOrSystemPolicy,
  tenantPolicy,
  updatedAt,
} from './_shared.ts';
import { users, workspaces } from './identity.ts';

export { NUMBER_SEQUENCE_TYPES };

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id);

/** 🔒 A stored file. The bytes live in the StorageAdapter under `storage_key`. */
export const files = pgTable(
  'files',
  {
    id: id(),
    workspaceId: workspaceId(),
    /** Hex SHA-256 of the content, verified on every download. */
    sha256: text('sha256').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    /** Media type detected from the content, never taken from the client. */
    mime: text('mime').notNull(),
    /** Opaque key in the storage; never derived from the file name. */
    storageKey: text('storage_key').notNull(),
    originalName: text('original_name').notNull(),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('files_storage_key_unique').on(t.storageKey),
    index('files_workspace_sha_idx').on(t.workspaceId, t.sha256),
    check('files_sha256_check', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    check('files_size_check', sql`${t.sizeBytes} >= 0`),
    tenantPolicy(),
  ],
);

/** Gapless number ranges (R-NUM-01…04). `next_value` can only grow (trigger). */
export const numberSequences = pgTable(
  'number_sequences',
  {
    workspaceId: workspaceId(),
    type: text('type', { enum: NUMBER_SEQUENCE_TYPES }).notNull(),
    /** Format with `%NUMBER` and optional date variables (R-NUM-03). */
    format: text('format').notNull(),
    nextValue: bigint('next_value', { mode: 'number' }).notNull(),
    /**
     * How many numbers this range has handed out. While it is 0 the start value may still be set
     * freely (R-NUM-05); from the first number on, the next number only grows (R-NUM-04).
     */
    issuedCount: bigint('issued_count', { mode: 'number' }).notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.type] }),
    check('number_sequences_next_value_check', sql`${t.nextValue} >= 1`),
    check('number_sequences_issued_count_check', sql`${t.issuedCount} >= 0`),
    check('number_sequences_format_check', sql`position('%NUMBER' in ${t.format}) > 0`),
    tenantPolicy(),
  ],
);

/**
 * Outbox: an event is written in the same transaction as the change it describes and
 * delivered afterwards (docs/architecture.md §6). `summary`/`diff` feed the audit log.
 */
export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: id(),
    workspaceId: workspaceId(),
    type: text('type').notNull(),
    version: integer('version').notNull(),
    payload: jsonb('payload').notNull(),
    occurredAt: instant('occurred_at').notNull(),
    actorKind: text('actor_kind', { enum: ACTOR_KINDS }).notNull(),
    /** User or API token; NULL for jobs. */
    actorId: uuid('actor_id'),
    /** Name of the job when `actor_kind = 'job'`. */
    actorLabel: text('actor_label'),
    requestId: text('request_id'),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    /** One German sentence for the audit log, e.g. "Rechnung RE-2046 festgeschrieben". */
    summary: text('summary').notNull(),
    /** Changed fields as `{ field: { from, to } }`. Never contains secrets. */
    diff: jsonb('diff'),
    dispatchedAt: instant('dispatched_at'),
  },
  (t) => [
    index('outbox_events_pending_idx')
      .on(t.occurredAt)
      .where(sql`${t.dispatchedAt} is null`),
    index('outbox_events_entity_idx').on(t.workspaceId, t.entityType, t.entityId),
    check('outbox_events_actor_kind_check', sql`${t.actorKind} in ('user', 'api_token', 'job')`),
    tenantOrSystemPolicy(),
  ],
);

/** One row per (event, handler) that ran: makes at-least-once delivery idempotent. */
export const eventDeliveries = pgTable(
  'event_deliveries',
  {
    eventId: uuid('event_id')
      .notNull()
      .references(() => outboxEvents.id),
    handler: text('handler').notNull(),
    workspaceId: workspaceId(),
    processedAt: instant('processed_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.handler] }), tenantPolicy()],
);

/**
 * 🔒 Audit log with a hash chain per workspace (R-GOBD-01/02, docs/security.md §7).
 * `hash` covers `prev_hash` and every other column of the row; `seq` is gapless per workspace.
 */
export const auditLog = pgTable(
  'audit_log',
  {
    id: id(),
    workspaceId: workspaceId(),
    seq: bigint('seq', { mode: 'number' }).notNull(),
    occurredAt: instant('occurred_at').notNull(),
    actorKind: text('actor_kind', { enum: ACTOR_KINDS }).notNull(),
    actorId: uuid('actor_id'),
    actorLabel: text('actor_label'),
    /** Event type, e.g. `invoice.finalized`. */
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    summary: text('summary').notNull(),
    diff: jsonb('diff'),
    requestId: text('request_id'),
    /** The event this entry was written for; makes the audit handler idempotent. */
    eventId: uuid('event_id').notNull(),
    prevHash: text('prev_hash').notNull(),
    hash: text('hash').notNull(),
  },
  (t) => [
    uniqueIndex('audit_log_workspace_seq_unique').on(t.workspaceId, t.seq),
    uniqueIndex('audit_log_event_unique').on(t.eventId),
    index('audit_log_entity_idx').on(t.workspaceId, t.entityType, t.entityId),
    index('audit_log_occurred_idx').on(t.workspaceId, t.occurredAt),
    check('audit_log_actor_kind_check', sql`${t.actorKind} in ('user', 'api_token', 'job')`),
    tenantPolicy(),
  ],
);

/** End of the audit chain per workspace. Locked (FOR UPDATE) while an entry is appended. */
export const auditChainHeads = pgTable(
  'audit_chain_heads',
  {
    workspaceId: workspaceId().primaryKey(),
    lastSeq: bigint('last_seq', { mode: 'number' }).notNull().default(0),
    lastHash: text('last_hash').notNull(),
    updatedAt: updatedAt(),
  },
  () => [tenantPolicy()],
);

/** Remembered answers for the `Idempotency-Key` header (docs/architecture.md §9). */
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    workspaceId: workspaceId(),
    key: text('key').notNull(),
    actorId: uuid('actor_id').notNull(),
    method: text('method').notNull(),
    path: text('path').notNull(),
    /** SHA-256 of the request body: the same key with another body is rejected. */
    requestHash: text('request_hash').notNull(),
    /** NULL while the first request is still running. */
    responseStatus: integer('response_status'),
    responseBody: jsonb('response_body'),
    createdAt: createdAt(),
    expiresAt: instant('expires_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.key] }),
    index('idempotency_keys_expires_idx').on(t.expiresAt),
    tenantPolicy(),
  ],
);

/**
 * Security-relevant events of the instance, independent of a workspace: sign-ins, failed
 * attempts, second-factor changes, workspace switches, instance administration.
 * Append-only for the app role (no UPDATE); old rows are removed by a retention job.
 */
export const securityEvents = pgTable(
  'security_events',
  {
    id: id(),
    occurredAt: instant('occurred_at').notNull().defaultNow(),
    /** e.g. `auth.signed_in`, `auth.failed`, `auth.two_factor_changed`, `workspace.switched`. */
    kind: text('kind').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    requestId: text('request_id'),
    /** Extra facts without secrets and without the attempted password or e-mail. */
    details: jsonb('details'),
  },
  (t) => [
    index('security_events_user_idx').on(t.userId, t.occurredAt),
    index('security_events_kind_idx').on(t.kind, t.occurredAt),
  ],
);
