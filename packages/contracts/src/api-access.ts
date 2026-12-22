import { z } from 'zod';
import { idSchema, instantSchema, pageOf, pageQuerySchema, textSchema } from './common.ts';
import {
  roleAllows,
  tokenScopeSchema,
  type Permission,
  type TokenScope,
  type WorkspaceRole,
} from './kernel/roles.ts';

// API tokens and webhooks (PLT-11, PLT-15). BillJack can be driven from
// outside – by scripts over the HTTP API and by AI assistants over MCP – with the same services,
// checks and rights as the interface. Webhooks report events to systems of the user.
//
// Secrets go out exactly once: the token in plain text when it is created, the signing secret of
// a webhook when it is created or rotated. BillJack keeps only a SHA-256 hash of a token and the
// webhook secret sealed by the kernel's keyring (docs/security.md §5, §10).

// ── API tokens ───────────────────────────────────────────────────────────────────────────────

/** Every token starts with this; secret scanners can recognise BillJack tokens by it. */
export const API_TOKEN_PREFIX = 'bj_';

/** `bj_` + 256 random bits in base64url (43 characters). */
export const API_TOKEN_PATTERN = /^bj_[A-Za-z0-9_-]{43}$/;

/** What the interface shows of a token after its creation: `bj_` + the first 8 characters. */
export const API_TOKEN_DISPLAY_PREFIX_LENGTH = API_TOKEN_PREFIX.length + 8;

export const API_TOKEN_DEFAULT_DAYS = 90;
export const API_TOKEN_MAX_DAYS = 365;

/** Active tokens of one user in one workspace. */
export const MAX_API_TOKENS_PER_USER = 20;

/** The permission of the user's role each scope needs (a token never exceeds its user). */
export const TOKEN_SCOPE_PERMISSIONS: Readonly<Record<TokenScope, Permission>> = {
  read: 'read',
  draft: 'write',
  finalize: 'write',
  send: 'write',
  bank: 'write',
};

/** True when the role of the user may hold every scope in the list. */
export function scopesWithinRole(role: WorkspaceRole, scopes: readonly TokenScope[]): boolean {
  return scopes.every((scope) => roleAllows(role, TOKEN_SCOPE_PERMISSIONS[scope]));
}

export const apiTokenScopesSchema = z
  .array(tokenScopeSchema)
  .min(1)
  .max(tokenScopeSchema.options.length)
  .refine((scopes) => new Set(scopes).size === scopes.length, {
    message: 'Each scope only once',
  });

export const API_TOKEN_STATUSES = ['active', 'expired', 'revoked'] as const;
export const apiTokenStatusSchema = z.enum(API_TOKEN_STATUSES);
export type ApiTokenStatus = z.infer<typeof apiTokenStatusSchema>;

/** `POST /api/v1/api-access/tokens` – default: only `read`, valid for 90 days. */
export const createApiTokenRequestSchema = z.object({
  /** What the token is for, e.g. „Buchhaltungs-Skript“ – shown in the protocol. */
  name: textSchema(80).refine((value) => !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value), {
    message: 'One line without control characters',
  }),
  scopes: apiTokenScopesSchema.default(['read']),
  expiresInDays: z.number().int().min(1).max(API_TOKEN_MAX_DAYS).default(API_TOKEN_DEFAULT_DAYS),
});
export type CreateApiTokenRequest = z.input<typeof createApiTokenRequestSchema>;

/** A token as the interface sees it – never the token itself, never its hash. */
export const apiTokenSchema = z.object({
  id: idSchema,
  name: z.string(),
  /** `bj_` and the first 8 characters, to recognise a token in a script. */
  prefix: z.string(),
  scopes: z.array(tokenScopeSchema),
  status: apiTokenStatusSchema,
  expiresAt: instantSchema,
  lastUsedAt: instantSchema.nullable(),
  revokedAt: instantSchema.nullable(),
  createdAt: instantSchema,
  owner: z.object({ userId: idSchema, name: z.string() }),
  /** The token belongs to the signed-in user. */
  isOwn: z.boolean(),
});
export type ApiToken = z.infer<typeof apiTokenSchema>;

/** `GET /api/v1/api-access/tokens` – own tokens; an owner sees those of every member. */
export const apiTokenListResponseSchema = z.object({ items: z.array(apiTokenSchema) });
export type ApiTokenListResponse = z.infer<typeof apiTokenListResponseSchema>;

/** The answer to the creation: the only time the token appears in plain text. */
export const createApiTokenResponseSchema = z.object({
  token: apiTokenSchema,
  secret: z.string().regex(API_TOKEN_PATTERN),
});
export type CreateApiTokenResponse = z.infer<typeof createApiTokenResponseSchema>;

// ── webhooks ─────────────────────────────────────────────────────────────────────────────────

/**
 * Events a webhook can subscribe to. They carry only IDs, amounts in cents, dates and enum values
 * (docs/architecture.md §6). Settings, members, mail and the API access itself are never sent.
 */
export const WEBHOOK_EVENT_TYPES = [
  'contact.created',
  'contact.updated',
  'contact.archived',
  'contact.unarchived',
  'product.created',
  'product.updated',
  'product.archived',
  'product.unarchived',
  'invoice.draft_created',
  'invoice.draft_discarded',
  'invoice.finalized',
  'invoice.open_amount_changed',
  'invoice.paid',
  'invoice.cancelled',
  'correction.finalized',
  'correction.refund_changed',
  'receipt.draft_created',
  'receipt.draft_discarded',
  'receipt.finalized',
  'receipt.open_amount_changed',
  'receipt.paid',
  'receipt.cancelled',
  'bank.account_created',
  'bank.account_updated',
  'bank.account_archived',
  'bank.account_unarchived',
  'bank.imported',
  'bank.transaction_recorded',
  'bank.transaction_state_changed',
] as const;
export const webhookEventTypeSchema = z.enum(WEBHOOK_EVENT_TYPES);
export type WebhookEventType = z.infer<typeof webhookEventTypeSchema>;

/** The event of a test delivery (`POST …/webhooks/:id/test`); not subscribable. */
export const WEBHOOK_PING_EVENT = 'webhook.ping';

/** Webhooks of one workspace (deleted ones not counted). */
export const MAX_WEBHOOKS_PER_WORKSPACE = 10;

/** After this many failed attempts in a row a webhook is paused (and shown as paused). */
export const WEBHOOK_MAX_CONSECUTIVE_FAILURES = 20;

/** Attempts per delivery: the first and up to five retries with growing pauses. */
export const MAX_WEBHOOK_ATTEMPTS = 6;

/** Headers of every delivery. */
export const WEBHOOK_SIGNATURE_HEADER = 'X-BillJack-Signature';
export const WEBHOOK_EVENT_HEADER = 'X-BillJack-Event';
export const WEBHOOK_DELIVERY_HEADER = 'X-BillJack-Delivery';

/** Signing secrets start with this; 256 random bits follow in base64url. */
export const WEBHOOK_SECRET_PATTERN = /^whsec_[A-Za-z0-9_-]{43}$/;

/**
 * Target of a webhook: an absolute `https` URL without user name, password or fragment. Whether
 * the host may be reached is decided by the server when it saves and before every delivery:
 * private, loopback and link-local addresses are refused, redirects are never followed
 * (docs/security.md §6). Plain `http` only towards a private address of a development or
 * test instance (`WEBHOOK_ALLOW_PRIVATE_HOSTS`).
 */
export const webhookUrlSchema = z
  .string()
  .trim()
  .max(2000)
  .pipe(z.url({ protocol: /^https?$/ }))
  .refine(
    (value) => {
      const url = new URL(value);
      return url.username === '' && url.password === '' && url.hash === '';
    },
    { message: 'No user name, password or fragment in the URL' },
  );

export const webhookEventsSchema = z
  .array(webhookEventTypeSchema)
  .min(1)
  .max(WEBHOOK_EVENT_TYPES.length)
  .refine((events) => new Set(events).size === events.length, {
    message: 'Each event only once',
  });

const webhookDescriptionSchema = textSchema(200)
  .refine((value) => !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value), {
    message: 'One line without control characters',
  })
  .nullable();

/** `POST /api/v1/api-access/webhooks` */
export const createWebhookRequestSchema = z.object({
  url: webhookUrlSchema,
  description: webhookDescriptionSchema.default(null),
  events: webhookEventsSchema,
});
export type CreateWebhookRequest = z.input<typeof createWebhookRequestSchema>;

/** `PATCH /api/v1/api-access/webhooks/:id` – only what is given changes. */
export const updateWebhookRequestSchema = z
  .object({
    url: webhookUrlSchema,
    description: webhookDescriptionSchema,
    events: webhookEventsSchema,
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: 'Nothing to change' });
export type UpdateWebhookRequest = z.input<typeof updateWebhookRequestSchema>;

export const WEBHOOK_STATUSES = ['active', 'paused'] as const;
export const webhookStatusSchema = z.enum(WEBHOOK_STATUSES);
export type WebhookStatus = z.infer<typeof webhookStatusSchema>;

/** `failures`: paused by BillJack after too many failed attempts; `manual`: by a person. */
export const WEBHOOK_PAUSE_REASONS = ['failures', 'manual'] as const;
export const webhookPauseReasonSchema = z.enum(WEBHOOK_PAUSE_REASONS);
export type WebhookPauseReason = z.infer<typeof webhookPauseReasonSchema>;

export const webhookSchema = z.object({
  id: idSchema,
  url: z.string(),
  description: z.string().nullable(),
  events: z.array(webhookEventTypeSchema),
  status: webhookStatusSchema,
  pausedReason: webhookPauseReasonSchema.nullable(),
  pausedAt: instantSchema.nullable(),
  consecutiveFailures: z.number().int().min(0),
  lastDeliveryAt: instantSchema.nullable(),
  lastSuccessAt: instantSchema.nullable(),
  createdAt: instantSchema,
});
export type Webhook = z.infer<typeof webhookSchema>;

export const webhookListResponseSchema = z.object({ items: z.array(webhookSchema) });
export type WebhookListResponse = z.infer<typeof webhookListResponseSchema>;

/** The answer to creating a webhook or rotating its secret: the only time the secret appears. */
export const webhookWithSecretResponseSchema = z.object({
  webhook: webhookSchema,
  secret: z.string().regex(WEBHOOK_SECRET_PATTERN),
});
export type WebhookWithSecretResponse = z.infer<typeof webhookWithSecretResponseSchema>;

export const WEBHOOK_DELIVERY_STATUSES = ['pending', 'succeeded', 'failed'] as const;
export const webhookDeliveryStatusSchema = z.enum(WEBHOOK_DELIVERY_STATUSES);
export type WebhookDeliveryStatus = z.infer<typeof webhookDeliveryStatusSchema>;

/**
 * Why an attempt failed. `target_rejected`: the host resolves to a private address (or is not
 * https); `redirect`: the receiver answered 3xx – redirects are never followed; `http_status`: any
 * other answer outside 2xx (see `responseStatus`).
 */
export const WEBHOOK_FAILURE_KINDS = [
  'target_rejected',
  'host_not_found',
  'connection_failed',
  'tls_failed',
  'timeout',
  'redirect',
  'http_status',
  'webhook_paused',
] as const;
export const webhookFailureKindSchema = z.enum(WEBHOOK_FAILURE_KINDS);
export type WebhookFailureKind = z.infer<typeof webhookFailureKindSchema>;

/** One delivery of one event to one webhook – the protocol shows no secret and no body. */
export const webhookDeliverySchema = z.object({
  id: idSchema,
  webhookId: idSchema,
  eventId: idSchema.nullable(),
  eventType: z.string(),
  status: webhookDeliveryStatusSchema,
  attempts: z.number().int().min(0),
  responseStatus: z.number().int().nullable(),
  failureKind: webhookFailureKindSchema.nullable(),
  nextAttemptAt: instantSchema.nullable(),
  lastAttemptAt: instantSchema.nullable(),
  deliveredAt: instantSchema.nullable(),
  createdAt: instantSchema,
});
export type WebhookDelivery = z.infer<typeof webhookDeliverySchema>;

/** `GET /api/v1/api-access/webhooks/:id/deliveries` – newest first. */
export const webhookDeliveryListQuerySchema = pageQuerySchema;
export const webhookDeliveryListResponseSchema = pageOf(webhookDeliverySchema);
export type WebhookDeliveryListResponse = z.infer<typeof webhookDeliveryListResponseSchema>;

/** `POST /api/v1/api-access/webhooks/:id/test` – queues a `webhook.ping` delivery. */
export const webhookTestResponseSchema = z.object({ delivery: webhookDeliverySchema });

/**
 * The body of every delivery. `data` is the payload of the event (IDs, amounts in cents, dates,
 * enum values); the receiver verifies `X-BillJack-Signature` before trusting any of it.
 */
export const webhookPayloadSchema = z.object({
  id: idSchema,
  type: z.string(),
  version: z.number().int().min(1),
  occurredAt: instantSchema,
  entity: z.object({ type: z.string(), id: idSchema }).nullable(),
  data: z.unknown(),
});
export type WebhookPayload = z.infer<typeof webhookPayloadSchema>;

// ── errors ───────────────────────────────────────────────────────────────────────────────────

export const API_ACCESS_ERROR_CODES = [
  /** 422 – the role of the user does not allow a requested scope; `details`: `ApiTokenScopeErrorDetails`. */
  'API_TOKEN_SCOPE_NOT_ALLOWED',
  /** 409 – the user already has `MAX_API_TOKENS_PER_USER` active tokens in this workspace. */
  'API_TOKEN_LIMIT_REACHED',
  /** 409 – the token is already revoked. */
  'API_TOKEN_ALREADY_REVOKED',
  /** 422 – the target cannot be used; `details`: `WebhookTargetErrorDetails`. */
  'WEBHOOK_TARGET_REJECTED',
  /** 409 – the workspace already has `MAX_WEBHOOKS_PER_WORKSPACE` webhooks. */
  'WEBHOOK_LIMIT_REACHED',
] as const;
export type ApiAccessErrorCode = (typeof API_ACCESS_ERROR_CODES)[number];

/** `details` of `API_TOKEN_SCOPE_NOT_ALLOWED`: the scopes the role does not allow. */
export const apiTokenScopeErrorDetailsSchema = z.object({
  scopes: z.array(tokenScopeSchema).min(1),
});
export type ApiTokenScopeErrorDetails = z.infer<typeof apiTokenScopeErrorDetailsSchema>;

export const WEBHOOK_TARGET_REJECTIONS = [
  /** Not `https` (plain `http` only towards a private test address with the switch on). */
  'not_https',
  /** The host is or resolves to a private, loopback, link-local or reserved address. */
  'private_address',
  /** The host does not resolve. */
  'host_not_found',
  /** A public host with a port below 1024 other than 443. */
  'port_not_allowed',
] as const;
export const webhookTargetRejectionSchema = z.enum(WEBHOOK_TARGET_REJECTIONS);
export type WebhookTargetRejection = z.infer<typeof webhookTargetRejectionSchema>;

/** `details` of `WEBHOOK_TARGET_REJECTED`. */
export const webhookTargetErrorDetailsSchema = z.object({ reason: webhookTargetRejectionSchema });
export type WebhookTargetErrorDetails = z.infer<typeof webhookTargetErrorDetailsSchema>;
