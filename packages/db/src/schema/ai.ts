// Tables of the AI module (docs/architecture.md §7, docs/data-model.md).
// Only `apps/api/src/modules/ai` reads and writes them.
// - `ai_settings`: one row per workspace – provider, model, optional base address, the key
//   sealed by the kernel's keyring (never in clear, never returned), the switches per
//   capability, the agreement to the transfer of data and the monthly call limit.
// - `ai_calls`: 🔒 every call to the provider – purpose, model, subject, token counts, duration,
//   outcome. Never a prompt, an answer or anything read from a document. Never changed, never
//   deleted (migration `ai_guards`).
// - `ai_suggestions`: what the AI proposed, with the same field names as the planned
//   `suggestions` table (3.1), so both can be merged later. 🔒 The proposal never changes; a
//   suggestion is decided once (open → accepted / rejected / superseded) and never deleted.
import {
  AI_CALL_PURPOSES,
  AI_CALL_STATUSES,
  AI_CAPABILITIES,
  AI_FAILURE_KINDS,
  AI_MODELS,
  AI_PROVIDERS,
  AI_SUBJECT_TYPES,
  AI_SUGGESTION_CONFIDENCES,
  AI_SUGGESTION_STATUSES,
  MAX_AI_MONTHLY_CALL_LIMIT,
} from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, instant, tenantPolicy, updatedAt } from './_shared.ts';
import { users, workspaces } from './identity.ts';

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id);

const list = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '));

export const aiSettings = pgTable(
  'ai_settings',
  {
    id: id(),
    workspaceId: workspaceId(),
    provider: text('provider', { enum: AI_PROVIDERS }).notNull().default('anthropic'),
    model: text('model', { enum: AI_MODELS }).notNull(),
    /** A compatible gateway or a locally run model; `null`: the provider's own address. */
    baseUrl: text('base_url'),
    /** Sealed key (`kernel/crypto`, purpose `ai.api_key`), never returned. */
    apiKeyEnc: text('api_key_enc'),
    apiKeyKeyVersion: integer('api_key_key_version'),
    /** The last four characters, to recognise the key in the settings. */
    apiKeyLast4: text('api_key_last4'),
    enabledCapabilities: text('enabled_capabilities')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /**
     * The address the owner agreed to send data to (`default` for the provider's own address);
     * a changed address needs the agreement again.
     */
    consentTarget: text('consent_target'),
    consentGivenAt: instant('consent_given_at'),
    consentGivenBy: uuid('consent_given_by').references(() => users.id),
    monthlyCallLimit: integer('monthly_call_limit').notNull(),
    /** The last connection test succeeded; cleared when key, address or model change. */
    verifiedAt: instant('verified_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('ai_settings_workspace_unique').on(t.workspaceId),
    check('ai_settings_provider_check', sql`${t.provider} in (${list(AI_PROVIDERS)})`),
    check('ai_settings_model_check', sql`${t.model} in (${list(AI_MODELS)})`),
    check(
      'ai_settings_base_url_check',
      sql`${t.baseUrl} is null
        or (${t.baseUrl} ~ '^https://[^[:space:][:cntrl:]@?#]+$' and char_length(${t.baseUrl}) <= 300)`,
    ),
    // The key comes complete (sealed text, key version, last four) or not at all.
    check(
      'ai_settings_key_check',
      sql`(${t.apiKeyEnc} is null and ${t.apiKeyKeyVersion} is null and ${t.apiKeyLast4} is null)
        or (${t.apiKeyEnc} is not null and ${t.apiKeyKeyVersion} is not null
            and ${t.apiKeyLast4} is not null and ${t.apiKeyKeyVersion} >= 1
            and char_length(${t.apiKeyLast4}) = 4 and ${t.apiKeyEnc} <> '')`,
    ),
    check(
      'ai_settings_capabilities_check',
      sql`${t.enabledCapabilities} <@ array[${list(AI_CAPABILITIES)}]::text[]
        and array_position(${t.enabledCapabilities}, null) is null`,
    ),
    // Agreement: address and time together, or neither.
    check(
      'ai_settings_consent_check',
      sql`(${t.consentTarget} is null and ${t.consentGivenAt} is null and ${t.consentGivenBy} is null)
        or (${t.consentTarget} is not null and ${t.consentGivenAt} is not null)`,
    ),
    check(
      'ai_settings_limit_check',
      sql`${t.monthlyCallLimit} between 0 and ${sql.raw(String(MAX_AI_MONTHLY_CALL_LIMIT))}`,
    ),
    tenantPolicy(),
  ],
);

export const aiCalls = pgTable(
  'ai_calls',
  {
    id: id(),
    workspaceId: workspaceId(),
    /** A capability or `connection_test`. */
    purpose: text('purpose', { enum: AI_CALL_PURPOSES }).notNull(),
    provider: text('provider', { enum: AI_PROVIDERS }).notNull(),
    model: text('model', { enum: AI_MODELS }).notNull(),
    /** What the call was about; both or neither (a text draft or a test has none). */
    subjectType: text('subject_type', { enum: AI_SUBJECT_TYPES }),
    subjectId: uuid('subject_id'),
    status: text('status', { enum: AI_CALL_STATUSES }).notNull(),
    /** Only for `failed`: why there was no answer. */
    failureKind: text('failure_kind', { enum: AI_FAILURE_KINDS }),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    durationMs: integer('duration_ms').notNull(),
    occurredAt: instant('occurred_at').notNull(),
    /** The person who started it; `null` for a job. */
    createdBy: uuid('created_by').references(() => users.id),
    /**
     * Read an attachment of the mailbox inbox on its own (known sender). These calls use at most
     * `AI_INBOX_SHARE_PERCENT` of the monthly limit.
     */
    inboxAutomatic: boolean('inbox_automatic').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('ai_calls_workspace_occurred_idx').on(t.workspaceId, t.occurredAt),
    index('ai_calls_workspace_subject_idx').on(
      t.workspaceId,
      t.subjectType,
      t.subjectId,
      t.occurredAt,
    ),
    check('ai_calls_purpose_check', sql`${t.purpose} in (${list(AI_CALL_PURPOSES)})`),
    check('ai_calls_provider_check', sql`${t.provider} in (${list(AI_PROVIDERS)})`),
    check('ai_calls_model_check', sql`${t.model} in (${list(AI_MODELS)})`),
    check('ai_calls_status_check', sql`${t.status} in (${list(AI_CALL_STATUSES)})`),
    check(
      'ai_calls_failure_check',
      sql`(${t.status} = 'failed' and ${t.failureKind} is not null
            and ${t.failureKind} in (${list(AI_FAILURE_KINDS)}))
        or (${t.status} <> 'failed' and ${t.failureKind} is null)`,
    ),
    check(
      'ai_calls_subject_check',
      sql`(${t.subjectType} is null and ${t.subjectId} is null)
        or (${t.subjectType} is not null and ${t.subjectId} is not null
            and ${t.subjectType} in (${list(AI_SUBJECT_TYPES)}))`,
    ),
    check(
      'ai_calls_counts_check',
      sql`${t.inputTokens} >= 0 and ${t.outputTokens} >= 0 and ${t.durationMs} >= 0`,
    ),
    tenantPolicy(),
  ],
);

export const aiSuggestions = pgTable(
  'ai_suggestions',
  {
    id: id(),
    workspaceId: workspaceId(),
    capability: text('capability', { enum: AI_CAPABILITIES }).notNull(),
    /** `rule` or `model:<id>`. */
    source: text('source').notNull(),
    /** The call that produced it; `null` for a rule. */
    callId: uuid('call_id').references(() => aiCalls.id),
    /** What it is about; both or neither (a text draft has none). */
    subjectType: text('subject_type', { enum: AI_SUBJECT_TYPES }),
    subjectId: uuid('subject_id'),
    /** The validated proposal (`aiProposalSchema`). Never changes. */
    proposal: jsonb('proposal').notNull(),
    /** Confidence per field (`high` / `medium` / `low`). */
    fieldConfidence: jsonb('field_confidence')
      .notNull()
      .default(sql`'{}'::jsonb`),
    confidence: text('confidence', { enum: AI_SUGGESTION_CONFIDENCES }).notNull(),
    reason: text('reason'),
    status: text('status', { enum: AI_SUGGESTION_STATUSES }).notNull().default('open'),
    decidedAt: instant('decided_at'),
    /** The person who decided; `null` when a newer suggestion superseded it. */
    decidedBy: uuid('decided_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('ai_suggestions_workspace_subject_idx').on(
      t.workspaceId,
      t.subjectType,
      t.subjectId,
      t.createdAt,
    ),
    index('ai_suggestions_call_idx').on(t.callId),
    // At most one open suggestion per capability and subject.
    uniqueIndex('ai_suggestions_open_unique')
      .on(t.workspaceId, t.capability, t.subjectType, t.subjectId)
      .where(sql`${t.status} = 'open' and ${t.subjectId} is not null`),
    check('ai_suggestions_capability_check', sql`${t.capability} in (${list(AI_CAPABILITIES)})`),
    check('ai_suggestions_source_check', sql`${t.source} ~ '^(rule|model:[a-z0-9._-]{1,100})$'`),
    check(
      'ai_suggestions_confidence_check',
      sql`${t.confidence} in (${list(AI_SUGGESTION_CONFIDENCES)})`,
    ),
    check(
      'ai_suggestions_subject_check',
      sql`(${t.subjectType} is null and ${t.subjectId} is null)
        or (${t.subjectType} is not null and ${t.subjectId} is not null
            and ${t.subjectType} in (${list(AI_SUBJECT_TYPES)}))`,
    ),
    check(
      'ai_suggestions_json_check',
      sql`jsonb_typeof(${t.proposal}) = 'object' and jsonb_typeof(${t.fieldConfidence}) = 'object'`,
    ),
    check(
      'ai_suggestions_reason_check',
      sql`${t.reason} is null or (char_length(${t.reason}) between 1 and 500
        and ${t.reason} !~ '[[:cntrl:]]')`,
    ),
    // Each state has what belongs to it (NULL-safe: every branch names what is set).
    check(
      'ai_suggestions_state_check',
      sql`(${t.status} = 'open' and ${t.decidedAt} is null and ${t.decidedBy} is null)
        or (${t.status} in ('accepted', 'rejected') and ${t.decidedAt} is not null
            and ${t.decidedBy} is not null)
        or (${t.status} = 'superseded' and ${t.decidedAt} is not null and ${t.decidedBy} is null)`,
    ),
    tenantPolicy(),
  ],
);
