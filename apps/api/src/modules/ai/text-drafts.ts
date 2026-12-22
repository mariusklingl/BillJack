// Drafts for the text of a mail (invoice, reminder). Data-sparing: only the template text with
// its placeholders, the form of address and the user's short wish go out – no names, numbers or
// amounts; the placeholders are filled locally when sending. The draft is a suggestion the
// interface shows next to the form; nothing is sent or saved without the user.
import type { AiTextDraftRequest, AiTextDraftResponse } from '@billjack/contracts';
import { aiCapabilityRegister, runCapability, type Ctx } from '../../kernel/index.ts';
import { failureOf, runCall } from './calls.ts';
import type { AiDeps } from './deps.ts';
import { limitReached } from './errors.ts';
import { requireOpen } from './gate.ts';
import { storeSuggestion } from './suggestions.ts';

/** `POST /ai/text-drafts` – the draft as a suggestion, or why there is none (the call counts). */
export async function draftText(
  ctx: Ctx,
  deps: AiDeps,
  request: AiTextDraftRequest,
): Promise<AiTextDraftResponse> {
  const row = await requireOpen(ctx, 'text_draft');
  const outcome = await runCall(ctx, deps, row, {
    purpose: 'text_draft',
    subject: null,
    run: (provider) => runCapability(provider, row.model, aiCapabilityRegister.text_draft, request),
  });
  if (outcome.status === 'limit_reached') throw limitReached(outcome.limit, outcome.used);
  if (outcome.status !== 'ok') return { suggestion: null, failure: failureOf(outcome) };
  const suggestion = await storeSuggestion(ctx, {
    capability: 'text_draft',
    model: row.model,
    callId: outcome.callId,
    subject: null,
    draft: outcome.result,
  });
  return { suggestion, failure: null };
}
