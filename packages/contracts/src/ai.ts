import { z } from 'zod';
import { centsSchema, dateSchema, idSchema, instantSchema } from './common.ts';
import { receiptOriginalAmountSchema, receiptSchema } from './receipts.ts';

// The AI layer (docs/architecture.md §7, RCP-14, ALC-12). A workspace stores the
// key of its AI provider in the settings (never in the environment), switches each capability on
// separately and gets suggestions – never bookings. Nothing leaves the system before a capability
// is switched on and the transfer of data was agreed to. Every call to the provider is recorded
// in `ai_calls` without any content; every result is a suggestion the user accepts or rejects.

// ── capabilities, providers, models ───────────────────────────────────────────────────────────

/** What the AI may be used for; each one is switched on separately (default: off). */
export const AI_CAPABILITIES = [
  /** Read an uploaded receipt (PDF, photo) and suggest its fields (RCP-14). */
  'receipt_extraction',
  /** Suggest a category for a bank line no rule matched (ALC-12). */
  'categorization',
  /** Rank the rule-based candidates of a bank line when they tie (ALC-12). */
  'match_assist',
  /** Draft the text of a mail for an invoice or a reminder. */
  'text_draft',
] as const;
export const aiCapabilitySchema = z.enum(AI_CAPABILITIES);
export type AiCapability = z.infer<typeof aiCapabilitySchema>;

/** `ai_calls` also records the connection test, which is no capability and needs no switch. */
export const AI_CALL_PURPOSES = [...AI_CAPABILITIES, 'connection_test'] as const;
export const aiCallPurposeSchema = z.enum(AI_CALL_PURPOSES);
export type AiCallPurpose = z.infer<typeof aiCallPurposeSchema>;

export const AI_PROVIDERS = ['anthropic'] as const;
export const aiProviderSchema = z.enum(AI_PROVIDERS);
export type AiProviderName = z.infer<typeof aiProviderSchema>;

/** The models a workspace may choose from; the first one is the default. */
export const AI_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const;
export const aiModelSchema = z.enum(AI_MODELS);
export type AiModel = z.infer<typeof aiModelSchema>;
export const DEFAULT_AI_MODEL: AiModel = 'claude-opus-5-5';

/** Cost protection: calls per calendar month (Europe/Berlin) and workspace. */
export const DEFAULT_AI_MONTHLY_CALL_LIMIT = 200;
export const MAX_AI_MONTHLY_CALL_LIMIT = 100_000;

/**
 * Attachments from the mailbox inbox are read by the AI on their own only when the sender is a
 * known contact – and then at most this share (in percent) of the monthly limit, so mail from
 * outside can never use up the calls one's own uploads need. Reading an
 * entry by hand ("Mit KI lesen") counts against the whole limit only.
 */
export const AI_INBOX_SHARE_PERCENT = 50;

/** Automatic calls for inbox attachments allowed per month under `monthlyCallLimit`. */
export function aiInboxCallLimit(monthlyCallLimit: number): number {
  return Math.floor((monthlyCallLimit * AI_INBOX_SHARE_PERCENT) / 100);
}

/** Why an automatic reading of an inbox attachment did not happen (event `ai.automatic_reading_skipped`). */
export const AI_AUTOMATIC_SKIP_REASONS = [
  /** The share of the monthly limit for the inbox is used up. */
  'share_used',
  /** The whole monthly limit is reached. */
  'limit_reached',
  /** Reading receipts was switched off, the key removed or the agreement withdrawn meanwhile. */
  'unavailable',
] as const;
export const aiAutomaticSkipReasonSchema = z.enum(AI_AUTOMATIC_SKIP_REASONS);
export type AiAutomaticSkipReason = z.infer<typeof aiAutomaticSkipReasonSchema>;

/** A receipt file larger than this is not sent to the model (the provider limit is 32 MB). */
export const MAX_AI_FILE_BYTES = 20 * 1024 * 1024;

const CONTROL_CHARACTERS = /\p{Cc}/u;
/** Line breaks and tabs are allowed in multi-line text, every other control character is not. */
const CONTROL_EXCEPT_LINES = /[^\P{Cc}\n\t]/u;

/** One line of text: trimmed, not empty, no control character. */
export const aiLineSchema = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !CONTROL_CHARACTERS.test(value), 'Expected no control characters');

/**
 * The optional address of a compatible gateway or a locally run model: `https` only, no user
 * name or password in it, no query or fragment. The server additionally refuses private,
 * loopback and link-local addresses (SSRF) unless `AI_ALLOW_PRIVATE_HOSTS` is set outside
 * production.
 */
export const aiBaseUrlSchema = z
  .url({ protocol: /^https$/ })
  .max(300)
  .refine((value) => {
    const url = new URL(value);
    return url.username === '' && url.password === '' && url.search === '' && url.hash === '';
  }, 'Expected an https address without credentials, query or fragment');

/**
 * A provider key as typed by the owner. Printable ASCII without spaces – a key never contains
 * anything else, and this keeps it out of headers it does not belong to.
 */
export const aiApiKeySchema = z
  .string()
  .trim()
  .min(8)
  .max(500)
  .regex(/^[\x21-\x7e]+$/, 'Expected printable characters without spaces');

// ── failures ──────────────────────────────────────────────────────────────────────────────────

/** Why a call did not bring a usable answer. Never carries text of the provider. */
export const AI_FAILURE_KINDS = [
  /** No key is stored. */
  'key_missing',
  /** The stored key cannot be opened (the master key changed). */
  'secret_unreadable',
  /** The provider refused the key. */
  'auth_failed',
  /** The key may not use this model or feature. */
  'permission_denied',
  /** The model is unknown to the provider or the gateway. */
  'model_not_found',
  'rate_limited',
  'overloaded',
  'unavailable',
  'timeout',
  /** The base address does not resolve. */
  'host_not_found',
  /** The base address resolves to an internal address (SSRF protection). */
  'host_not_allowed',
  /** The answer was larger than the limit. */
  'response_too_large',
  /** The provider rejected the request as malformed. */
  'bad_request',
  /** The model declined to answer (`stop_reason: refusal`). */
  'refused',
  /** The answer was cut off (`max_tokens`, context window). */
  'truncated',
  /** The answer did not match the expected schema or failed the plausibility checks. */
  'invalid_response',
  'unknown',
] as const;
export const aiFailureKindSchema = z.enum(AI_FAILURE_KINDS);
export type AiFailureKind = z.infer<typeof aiFailureKindSchema>;

/** Outcome of one recorded call. `failed`: no answer at all (`failureKind` says why). */
export const AI_CALL_STATUSES = ['ok', 'refused', 'truncated', 'invalid', 'failed'] as const;
export const aiCallStatusSchema = z.enum(AI_CALL_STATUSES);
export type AiCallStatus = z.infer<typeof aiCallStatusSchema>;

// ── settings ──────────────────────────────────────────────────────────────────────────────────

/** `GET /ai/settings` – the key itself never appears, only whether one is stored. */
export const aiSettingsSchema = z.object({
  provider: aiProviderSchema,
  model: aiModelSchema,
  baseUrl: z.string().nullable(),
  hasKey: z.boolean(),
  /** The last four characters of the stored key, to recognise it. */
  keyLast4: z.string().length(4).nullable(),
  enabledCapabilities: z.array(aiCapabilitySchema),
  /**
   * When the owner agreed that data goes to the provider at the current address; `null`: not yet
   * (or the address changed since).
   */
  consentGivenAt: instantSchema.nullable(),
  monthlyCallLimit: z.number().int().min(0).max(MAX_AI_MONTHLY_CALL_LIMIT),
  /** Calls this calendar month (connection tests do not count). */
  usage: z.object({
    month: z.string().regex(/^\d{4}-\d{2}$/),
    calls: z.number().int().min(0),
  }),
  /** The last connection test succeeded; cleared by every change of key, address or model. */
  verifiedAt: instantSchema.nullable(),
  updatedAt: instantSchema.nullable(),
});
export type AiSettings = z.infer<typeof aiSettingsSchema>;

/**
 * `PUT /ai/settings`. Switching a capability on needs the agreement to the transfer of data:
 * given once per address with `acceptDataTransfer: true`, otherwise `AI_CONSENT_REQUIRED`.
 */
export const saveAiSettingsRequestSchema = z.object({
  model: aiModelSchema,
  baseUrl: aiBaseUrlSchema.nullable(),
  enabledCapabilities: z
    .array(aiCapabilitySchema)
    .max(AI_CAPABILITIES.length)
    .refine((list) => new Set(list).size === list.length, 'Expected every capability once'),
  monthlyCallLimit: z.number().int().min(0).max(MAX_AI_MONTHLY_CALL_LIMIT),
  acceptDataTransfer: z.boolean().default(false),
});
export type SaveAiSettingsRequest = z.infer<typeof saveAiSettingsRequestSchema>;

/** `PUT /ai/settings/key` – the key goes in once and never comes back. */
export const setAiKeyRequestSchema = z.object({ apiKey: aiApiKeySchema });
export type SetAiKeyRequest = z.infer<typeof setAiKeyRequestSchema>;

/** `POST /ai/settings/test` – a smallest call; never shows a text of the provider. */
export const aiConnectionTestResponseSchema = z.object({
  ok: z.boolean(),
  failure: aiFailureKindSchema.nullable(),
  settings: aiSettingsSchema,
});
export type AiConnectionTestResponse = z.infer<typeof aiConnectionTestResponseSchema>;

// ── suggestions ───────────────────────────────────────────────────────────────────────────────

/**
 * `open` waits for a decision; `accepted` and `rejected` were decided by a person; `superseded`:
 * a newer suggestion for the same subject replaced it before anyone decided.
 */
export const AI_SUGGESTION_STATUSES = ['open', 'accepted', 'rejected', 'superseded'] as const;
export const aiSuggestionStatusSchema = z.enum(AI_SUGGESTION_STATUSES);
export type AiSuggestionStatus = z.infer<typeof aiSuggestionStatusSchema>;

/** What a suggestion is about; a text draft has no subject. */
export const AI_SUBJECT_TYPES = ['receipt', 'transaction'] as const;
export const aiSubjectTypeSchema = z.enum(AI_SUBJECT_TYPES);
export type AiSubjectType = z.infer<typeof aiSubjectTypeSchema>;

/** How sure the model is about one field. */
export const AI_FIELD_CONFIDENCES = ['high', 'medium', 'low'] as const;
export const aiFieldConfidenceSchema = z.enum(AI_FIELD_CONFIDENCES);
export type AiFieldConfidence = z.infer<typeof aiFieldConfidenceSchema>;

/** The fields of a receipt suggestion that carry a confidence. */
export const RECEIPT_PROPOSAL_FIELDS = [
  'counterpartyName',
  'number',
  'receiptDate',
  'dueDate',
  'serviceDate',
  'grossCents',
  'items',
  'categoryId',
] as const;
export const receiptProposalFieldSchema = z.enum(RECEIPT_PROPOSAL_FIELDS);
export type ReceiptProposalField = z.infer<typeof receiptProposalFieldSchema>;

/** One line of a receipt suggestion; amounts gross in EUR cents. */
export const receiptProposalItemSchema = z.object({
  description: aiLineSchema(500).nullable(),
  /** `null` for a receipt in another currency: the EUR amount comes from the bank line. */
  amountCents: centsSchema.min(1).nullable(),
  categoryId: idSchema.nullable(),
});
export type ReceiptProposalItem = z.infer<typeof receiptProposalItemSchema>;

/**
 * What the AI read from a receipt – checked like user input before it is stored: amounts are
 * integer cents, dates real and plausible, the items add up to `grossCents` (otherwise there are
 * none), categories exist in the workspace and fit the direction. `contactId` comes from a local
 * comparison with the contacts afterwards; contacts are never sent to the provider.
 */
export const receiptProposalSchema = z.object({
  kind: z.literal('receipt'),
  counterpartyName: aiLineSchema(200).nullable(),
  contactId: idSchema.nullable(),
  number: aiLineSchema(100).nullable(),
  receiptDate: dateSchema.nullable(),
  dueDate: dateSchema.nullable(),
  serviceDate: dateSchema.nullable(),
  /** Total in EUR cents; `null` for a receipt in another currency (see `original`). */
  grossCents: centsSchema.min(1).nullable(),
  original: receiptOriginalAmountSchema.nullable(),
  /** The category for the whole receipt; items without one take it on accepting. */
  categoryId: idSchema.nullable(),
  items: z.array(receiptProposalItemSchema).max(50),
});
export type ReceiptProposal = z.infer<typeof receiptProposalSchema>;

/** `categorization`: one category for a bank line. */
export const categoryProposalSchema = z.object({
  kind: z.literal('category'),
  categoryId: idSchema,
});
export type CategoryProposal = z.infer<typeof categoryProposalSchema>;

/** `match_assist`: the rule-based candidates in the order the model prefers. */
export const matchProposalSchema = z.object({
  kind: z.literal('match'),
  candidateIds: z.array(idSchema).min(1).max(20),
});
export type MatchProposal = z.infer<typeof matchProposalSchema>;

/** Multi-line text: line breaks and tabs, no other control characters. */
const multiLineSchema = (max: number) =>
  z
    .string()
    .max(max)
    .refine((value) => !CONTROL_EXCEPT_LINES.test(value), 'Expected no control characters');

/** `text_draft`: subject and body of a mail, placeholders (`{{document.number}}`) kept. */
export const textProposalSchema = z.object({
  kind: z.literal('text'),
  subject: aiLineSchema(200),
  body: multiLineSchema(5000).refine((value) => value.trim().length > 0, 'Expected a text'),
});
export type TextProposal = z.infer<typeof textProposalSchema>;

export const aiProposalSchema = z.discriminatedUnion('kind', [
  receiptProposalSchema,
  categoryProposalSchema,
  matchProposalSchema,
  textProposalSchema,
]);
export type AiProposal = z.infer<typeof aiProposalSchema>;

/** The overall confidence the interface shows (`SuggestionCard`). */
export const AI_SUGGESTION_CONFIDENCES = ['certain', 'likely'] as const;
export const aiSuggestionConfidenceSchema = z.enum(AI_SUGGESTION_CONFIDENCES);

export const aiSuggestionSchema = z.object({
  id: idSchema,
  capability: aiCapabilitySchema,
  /** `rule` or `model:<id>` (docs/architecture.md §7). */
  source: z.string(),
  subjectType: aiSubjectTypeSchema.nullable(),
  subjectId: idSchema.nullable(),
  status: aiSuggestionStatusSchema,
  confidence: aiSuggestionConfidenceSchema,
  fieldConfidence: z.partialRecord(receiptProposalFieldSchema, aiFieldConfidenceSchema),
  /** One sentence of the model why – data, shown as text only. */
  reason: z.string().nullable(),
  proposal: aiProposalSchema,
  createdAt: instantSchema,
  decidedAt: instantSchema.nullable(),
});
export type AiSuggestion = z.infer<typeof aiSuggestionSchema>;

/** Why reading a receipt cannot start now; `null`: it can. */
export const AI_RECEIPT_BLOCKERS = [
  'disabled',
  'key_missing',
  'consent_missing',
  'limit_reached',
  'not_draft',
  'file_missing',
  'file_too_large',
] as const;
export const aiReceiptBlockerSchema = z.enum(AI_RECEIPT_BLOCKERS);
export type AiReceiptBlocker = z.infer<typeof aiReceiptBlockerSchema>;

/** The last call for a subject, for the state shown next to it. */
export const aiLastCallSchema = z.object({
  status: aiCallStatusSchema,
  failure: aiFailureKindSchema.nullable(),
  occurredAt: instantSchema,
});
export type AiLastCall = z.infer<typeof aiLastCallSchema>;

/**
 * `GET /ai/receipts/:id` and the answer of `POST /ai/receipts/:id/extract`: what the receipt
 * editor shows in its suggestion slot.
 */
export const aiReceiptStateSchema = z.object({
  /** The capability is switched on in this workspace (the slot stays empty otherwise). */
  enabled: z.boolean(),
  blocker: aiReceiptBlockerSchema.nullable(),
  /** The open suggestion, else the latest decided one; `null`: none yet. */
  suggestion: aiSuggestionSchema.nullable(),
  lastCall: aiLastCallSchema.nullable(),
});
export type AiReceiptState = z.infer<typeof aiReceiptStateSchema>;

/** `POST /ai/suggestions/:id/accept` – `revision` of the draft the suggestion fills. */
export const acceptAiSuggestionRequestSchema = z.object({
  revision: z.number().int().min(1).optional(),
});
export type AcceptAiSuggestionRequest = z.infer<typeof acceptAiSuggestionRequestSchema>;

/** Answer of accept and reject; `receipt` is the filled draft after accepting a receipt suggestion. */
export const aiDecisionResponseSchema = z.object({
  suggestion: aiSuggestionSchema,
  receipt: receiptSchema.nullable(),
});
export type AiDecisionResponse = z.infer<typeof aiDecisionResponseSchema>;

// ── text drafts ───────────────────────────────────────────────────────────────────────────────

export const AI_TEXT_PURPOSES = ['invoice_mail', 'reminder_mail'] as const;
export const aiTextPurposeSchema = z.enum(AI_TEXT_PURPOSES);
export type AiTextPurpose = z.infer<typeof aiTextPurposeSchema>;

/**
 * `POST /ai/text-drafts`. Data-sparing: only the template text with its placeholders and a short
 * wish go out – no names, numbers or amounts; the placeholders are filled locally when sending.
 */
export const aiTextDraftRequestSchema = z.object({
  purpose: aiTextPurposeSchema,
  formOfAddress: z.enum(['formal', 'informal']),
  subject: aiLineSchema(200),
  body: multiLineSchema(5000),
  instruction: aiLineSchema(500).nullable().default(null),
});
export type AiTextDraftRequest = z.infer<typeof aiTextDraftRequestSchema>;

/** The draft as a suggestion, or why there is none (the call is recorded either way). */
export const aiTextDraftResponseSchema = z.object({
  suggestion: aiSuggestionSchema.nullable(),
  failure: aiFailureKindSchema.nullable(),
});
export type AiTextDraftResponse = z.infer<typeof aiTextDraftResponseSchema>;

// ── errors ────────────────────────────────────────────────────────────────────────────────────

export const AI_ERROR_CODES = [
  /** 409 – the capability is switched off; `details.capability`. */
  'AI_CAPABILITY_DISABLED',
  /** 409 – no key is stored. */
  'AI_KEY_MISSING',
  /** 409 – switching on (or using) needs the agreement to the transfer of data first. */
  'AI_CONSENT_REQUIRED',
  /** 429 – the monthly call limit is reached; `details.limit`, `details.used`. */
  'AI_LIMIT_REACHED',
  /** 422 – the base address cannot be used; `details.failure`. */
  'AI_BASE_URL_REJECTED',
  /** 409 – the suggestion was decided already. */
  'AI_SUGGESTION_DECIDED',
  /** 409 – the subject can no longer be changed (e.g. the receipt is finalized). */
  'AI_SUBJECT_NOT_EDITABLE',
  /** 409 – the receipt has no file, or one that is too large; `details.reason`. */
  'AI_FILE_UNSUITABLE',
] as const;
export type AiErrorCode = (typeof AI_ERROR_CODES)[number];

export const aiCapabilityDisabledErrorDetailsSchema = z.object({ capability: aiCapabilitySchema });
export const aiLimitReachedErrorDetailsSchema = z.object({
  limit: z.number().int().min(0),
  used: z.number().int().min(0),
});
export const aiBaseUrlRejectedErrorDetailsSchema = z.object({
  failure: z.enum(['host_not_found', 'host_not_allowed', 'timeout']),
});
export const aiFileUnsuitableErrorDetailsSchema = z.object({
  reason: z.enum(['file_missing', 'file_too_large']),
});
