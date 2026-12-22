import { z } from 'zod';
import {
  aiAutomaticSkipReasonSchema,
  aiCapabilitySchema,
  aiFailureKindSchema,
  aiModelSchema,
  aiSubjectTypeSchema,
} from '../ai.ts';
import { idSchema } from '../common.ts';
import { defineEvent } from './define.ts';

// Events of the AI module. They carry IDs, switches and kinds – never a key,
// a base address, a prompt, an answer of the model or anything read from a document. Single
// calls to the provider raise no event: they are recorded in `ai_calls`, without content.

/** Model, address, switches or limit were saved (`consentGiven`: the agreement was given now). */
export const AiSettingsSaved = defineEvent(
  'ai.settings_saved',
  1,
  z.object({
    model: aiModelSchema,
    hasBaseUrl: z.boolean(),
    enabledCapabilities: z.array(aiCapabilitySchema),
    monthlyCallLimit: z.number().int().min(0),
    consentGiven: z.boolean(),
  }),
);

/** A key was stored or removed. Never carries any part of the key. */
export const AiKeyChanged = defineEvent(
  'ai.key_changed',
  1,
  z.object({ change: z.enum(['set', 'removed']) }),
);

/** A connection test ran. */
export const AiConnectionTested = defineEvent(
  'ai.connection_tested',
  1,
  z.object({ ok: z.boolean(), failure: aiFailureKindSchema.nullable() }),
);

/** A suggestion waits for a decision. */
export const AiSuggestionCreated = defineEvent(
  'ai.suggestion_created',
  1,
  z.object({
    suggestionId: idSchema,
    capability: aiCapabilitySchema,
    subjectType: aiSubjectTypeSchema.nullable(),
    subjectId: idSchema.nullable(),
  }),
);

/** A person accepted or rejected a suggestion, or a newer one superseded it. */
export const AiSuggestionDecided = defineEvent(
  'ai.suggestion_decided',
  1,
  z.object({
    suggestionId: idSchema,
    capability: aiCapabilitySchema,
    subjectType: aiSubjectTypeSchema.nullable(),
    subjectId: idSchema.nullable(),
    decision: z.enum(['accepted', 'rejected', 'superseded']),
  }),
);

/**
 * An attachment of the mailbox inbox was queued to be read automatically, and the call did not
 * happen when its turn came (share of the inbox or monthly limit used up, or reading switched
 * off). The inbox shows it at the entry; reading it by hand stays possible.
 */
export const AiAutomaticReadingSkipped = defineEvent(
  'ai.automatic_reading_skipped',
  1,
  z.object({ receiptId: idSchema, reason: aiAutomaticSkipReasonSchema }),
);
