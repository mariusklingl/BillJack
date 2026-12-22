// Suggestions of the AI (docs/architecture.md §7): stored with the validated proposal, the
// confidence per field and the call that produced them. A suggestion is a suggestion: nothing is
// applied before a person accepts it, nothing is ever finalized, and a newer suggestion for the
// same subject supersedes the open one. Every decision is kept.
import {
  aiEvents,
  aiProposalSchema,
  aiSuggestionSchema,
  type AiCapability,
  type AiModel,
  type AiSubjectType,
  type AiSuggestion,
} from '@billjack/contracts';
import type { AiSuggestionDraft, Ctx } from '../../kernel/index.ts';
import * as repo from './repo.ts';

type Subject = { readonly type: AiSubjectType; readonly id: string };

export function toSuggestion(row: repo.SuggestionRow): AiSuggestion {
  return aiSuggestionSchema.parse({
    id: row.id,
    capability: row.capability,
    source: row.source,
    subjectType: row.subjectType,
    subjectId: row.subjectId,
    status: row.status,
    confidence: row.confidence,
    fieldConfidence: row.fieldConfidence,
    reason: row.reason,
    proposal: row.proposal,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
  });
}

const entityOf = (row: repo.SuggestionRow) =>
  row.subjectType !== null && row.subjectId !== null
    ? { type: row.subjectType, id: row.subjectId }
    : { type: 'ai_suggestion', id: row.id };

/** Records a decision and its event. */
export async function decide(
  ctx: Ctx,
  row: repo.SuggestionRow,
  decision: 'accepted' | 'rejected' | 'superseded',
): Promise<repo.SuggestionRow> {
  const decided = await repo.decideSuggestion(ctx, row.id, decision);
  await ctx.emit(
    aiEvents.AiSuggestionDecided,
    {
      suggestionId: row.id,
      capability: row.capability,
      subjectType: row.subjectType,
      subjectId: row.subjectId,
      decision,
    },
    {
      entity: entityOf(row),
      summary:
        decision === 'accepted'
          ? 'KI-Vorschlag übernommen'
          : decision === 'rejected'
            ? 'KI-Vorschlag verworfen'
            : 'KI-Vorschlag durch neueren ersetzt',
    },
  );
  return decided;
}

/**
 * Stores a checked result as an open suggestion; an open one for the same subject is superseded.
 * The proposal is checked against the contract once more before it is written.
 */
export async function storeSuggestion(
  ctx: Ctx,
  input: {
    readonly capability: AiCapability;
    readonly model: AiModel;
    readonly callId: string;
    readonly subject: Subject | null;
    readonly draft: AiSuggestionDraft;
  },
): Promise<AiSuggestion> {
  const proposal = aiProposalSchema.parse(input.draft.proposal);
  if (input.subject !== null) {
    const open = await repo.findOpenSuggestion(ctx, input.capability, input.subject);
    if (open) await decide(ctx, open, 'superseded');
  }
  const row = await repo.insertSuggestion(ctx, {
    capability: input.capability,
    source: `model:${input.model}`,
    callId: input.callId,
    subject: input.subject,
    proposal,
    fieldConfidence: { ...input.draft.fieldConfidence },
    confidence: input.draft.confidence,
    reason: input.draft.reason,
  });
  await ctx.emit(
    aiEvents.AiSuggestionCreated,
    {
      suggestionId: row.id,
      capability: row.capability,
      subjectType: row.subjectType,
      subjectId: row.subjectId,
    },
    { entity: entityOf(row), summary: 'KI-Vorschlag erstellt' },
  );
  return toSuggestion(row);
}
