// Tables of the API access (docs/data-model.md §„API-Token, MCP“, API access).
// - `api_tokens`: read by the kernel's token sign-in (`apps/api/src/kernel/auth/tokens`) – before
//   a workspace is known, so the table carries the `tenant_or_system` policy – and managed by the
//   module `apps/api/src/modules/api-access`. Only the SHA-256 hash of a token is stored, never
//   the token. 🔒 What a token is (hash, owner, scopes, expiry) never changes; a revocation is
//   final; no token is ever deleted (migration `…_api_access_guards`).
// - `webhooks`: targets of a workspace. The signing secret only sealed by the kernel's keyring
//   (AES-256-GCM, bound to workspace and purpose). 🔒 A deleted webhook stays as it is.
// - `webhook_deliveries`: one row per event and webhook. 🔒 A finished delivery never changes;
//   no delivery is ever deleted.
import {
  MAX_WEBHOOK_ATTEMPTS,
  TOKEN_SCOPES,
  WEBHOOK_DELIVERY_STATUSES,
  WEBHOOK_FAILURE_KINDS,
  WEBHOOK_PAUSE_REASONS,
  WEBHOOK_STATUSES,
} from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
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

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id);

const list = (values: readonly (string | number)[]) =>
  sql.raw(
    values.map((value) => (typeof value === 'number' ? String(value) : `'${value}'`)).join(', '),
  );

export const apiTokens = pgTable(
  'api_tokens',
  {
    id: id(),
    workspaceId: workspaceId(),
    /** The token acts as this user – never with more than the user's role. */
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    name: text('name').notNull(),
    /** `bj_` + the first 8 characters, for recognising a token; not enough to use it. */
    tokenPrefix: text('token_prefix').notNull(),
    /** SHA-256 of the whole token, hex. */
    tokenHash: text('token_hash').notNull(),
    scopes: text('scopes').array().notNull(),
    expiresAt: instant('expires_at').notNull(),
    lastUsedAt: instant('last_used_at'),
    revokedAt: instant('revoked_at'),
    /** Who revoked it (the owner of the token or an owner of the workspace). */
    revokedBy: uuid('revoked_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('api_tokens_hash_unique').on(t.tokenHash),
    index('api_tokens_workspace_user_idx').on(t.workspaceId, t.userId),
    check('api_tokens_hash_check', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check('api_tokens_prefix_check', sql`${t.tokenPrefix} ~ '^bj_[A-Za-z0-9_-]{8}$'`),
    check(
      'api_tokens_name_check',
      sql`length(${t.name}) between 1 and 80 and ${t.name} !~ '[[:cntrl:]]'`,
    ),
    check(
      'api_tokens_scopes_check',
      sql`cardinality(${t.scopes}) between 1 and ${sql.raw(String(TOKEN_SCOPES.length))}
        and ${t.scopes} <@ array[${list(TOKEN_SCOPES)}]::text[]`,
    ),
    check('api_tokens_expiry_check', sql`${t.expiresAt} > ${t.createdAt}`),
    // Revoked: when and by whom – both or neither (a CHECK passes on NULL, so both branches say it).
    check(
      'api_tokens_revoked_check',
      sql`(${t.revokedAt} is null and ${t.revokedBy} is null)
        or (${t.revokedAt} is not null and ${t.revokedBy} is not null)`,
    ),
    tenantOrSystemPolicy(),
  ],
);

export const webhooks = pgTable(
  'webhooks',
  {
    id: id(),
    workspaceId: workspaceId(),
    url: text('url').notNull(),
    description: text('description'),
    events: text('events').array().notNull(),
    /** Sealed signing secret (`kernel/crypto`), never returned after creation or rotation. */
    secretEnc: text('secret_enc').notNull(),
    secretKeyVersion: integer('secret_key_version').notNull(),
    status: text('status', { enum: WEBHOOK_STATUSES }).notNull().default('active'),
    pausedReason: text('paused_reason', { enum: WEBHOOK_PAUSE_REASONS }),
    pausedAt: instant('paused_at'),
    /** Failed attempts in a row; a success resets it, 20 pause the webhook. */
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    lastDeliveryAt: instant('last_delivery_at'),
    lastSuccessAt: instant('last_success_at'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    /** Deleted webhooks stay for the delivery protocol; they receive nothing. */
    deletedAt: instant('deleted_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('webhooks_workspace_idx').on(t.workspaceId),
    check('webhooks_url_check', sql`${t.url} ~ '^https?://' and length(${t.url}) <= 2000`),
    check(
      'webhooks_description_check',
      sql`${t.description} is null
        or (length(${t.description}) between 1 and 200 and ${t.description} !~ '[[:cntrl:]]')`,
    ),
    check('webhooks_events_check', sql`cardinality(${t.events}) >= 1`),
    check('webhooks_key_check', sql`${t.secretKeyVersion} >= 1`),
    check('webhooks_failures_check', sql`${t.consecutiveFailures} >= 0`),
    check(
      'webhooks_pause_check',
      sql`(${t.status} = 'active' and ${t.pausedAt} is null and ${t.pausedReason} is null)
        or (${t.status} = 'paused' and ${t.pausedAt} is not null and ${t.pausedReason} is not null
            and ${t.pausedReason} in (${list(WEBHOOK_PAUSE_REASONS)}))`,
    ),
    tenantPolicy(),
  ],
);

export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: id(),
    workspaceId: workspaceId(),
    webhookId: uuid('webhook_id')
      .notNull()
      .references(() => webhooks.id),
    /** The event of the outbox; `null` for a test delivery (`webhook.ping`). */
    eventId: uuid('event_id'),
    eventType: text('event_type').notNull(),
    /** The body exactly as signed and sent – every attempt sends the same bytes. */
    body: jsonb('body').notNull(),
    status: text('status', { enum: WEBHOOK_DELIVERY_STATUSES }).notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    responseStatus: integer('response_status'),
    failureKind: text('failure_kind', { enum: WEBHOOK_FAILURE_KINDS }),
    nextAttemptAt: instant('next_attempt_at'),
    lastAttemptAt: instant('last_attempt_at'),
    deliveredAt: instant('delivered_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('webhook_deliveries_webhook_idx').on(t.workspaceId, t.webhookId, t.createdAt),
    uniqueIndex('webhook_deliveries_event_unique')
      .on(t.webhookId, t.eventId)
      .where(sql`${t.eventId} is not null`),
    check(
      'webhook_deliveries_attempts_check',
      sql`${t.attempts} between 0 and ${sql.raw(String(MAX_WEBHOOK_ATTEMPTS))}`,
    ),
    check(
      'webhook_deliveries_response_check',
      sql`${t.responseStatus} is null or ${t.responseStatus} between 100 and 599`,
    ),
    check(
      'webhook_deliveries_failure_check',
      sql`${t.failureKind} is null or ${t.failureKind} in (${list(WEBHOOK_FAILURE_KINDS)})`,
    ),
    // pending: not delivered; succeeded: delivered, no failure; failed: a failure, not delivered.
    check(
      'webhook_deliveries_status_check',
      sql`(${t.status} = 'pending' and ${t.deliveredAt} is null)
        or (${t.status} = 'succeeded' and ${t.deliveredAt} is not null and ${t.failureKind} is null)
        or (${t.status} = 'failed' and ${t.deliveredAt} is null and ${t.failureKind} is not null)`,
    ),
    tenantPolicy(),
  ],
);
