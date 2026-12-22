// One call to the provider, the only way the module reaches it. In this order: the calls of the
// workspace are serialized, the monthly limit is checked (connection tests do not count), the key
// is opened, the provider is called, and the call is recorded in `ai_calls` – purpose, model,
// subject, tokens, duration and outcome, never content. A failure is returned, not thrown: a
// thrown error would roll back the record of a call that did leave the system.
import {
  aiInboxCallLimit,
  type AiCallPurpose,
  type AiFailureKind,
  type AiSubjectType,
} from '@billjack/contracts';
import { performance } from 'node:perf_hooks';
import {
  AiProviderError,
  type AiProvider,
  type AiRunResult,
  type Ctx,
} from '../../kernel/index.ts';
import type { AiDeps } from './deps.ts';
import * as repo from './repo.ts';
import { openKey } from './key.ts';

export interface CallSpec<Result> {
  readonly purpose: AiCallPurpose;
  readonly subject: { readonly type: AiSubjectType; readonly id: string } | null;
  /**
   * An automatic reading of an inbox attachment: allowed only while the inbox's share of the
   * monthly limit is not used up (`AI_INBOX_SHARE_PERCENT`), checked under the same lock.
   */
  readonly inboxAutomatic?: boolean;
  run(provider: AiProvider): Promise<AiRunResult<Result>>;
}

export type CallOutcome<Result> =
  | { readonly status: 'ok'; readonly result: Result; readonly callId: string }
  | { readonly status: 'refused' | 'truncated' | 'invalid'; readonly callId: string }
  | { readonly status: 'failed'; readonly failure: AiFailureKind; readonly callId: string }
  | { readonly status: 'limit_reached'; readonly limit: number; readonly used: number }
  | { readonly status: 'share_used'; readonly limit: number; readonly used: number };

/** Why a call brought no result, as the interface shows it; `null` for a result. */
export function failureOf(outcome: CallOutcome<unknown>): AiFailureKind | null {
  switch (outcome.status) {
    case 'ok':
      return null;
    case 'refused':
      return 'refused';
    case 'truncated':
      return 'truncated';
    case 'invalid':
      return 'invalid_response';
    case 'failed':
      return outcome.failure;
    case 'limit_reached':
    case 'share_used':
      return null;
  }
}

/** Automatic inbox calls used this month and whether one more is allowed. Read-only. */
export async function inboxShareOf(
  ctx: Ctx,
  row: repo.SettingsRow,
): Promise<{ used: number; limit: number; reached: boolean }> {
  const used = await repo.countCallsThisMonth(ctx, ctx.clock.today(), {
    inboxAutomaticOnly: true,
  });
  const limit = aiInboxCallLimit(row.monthlyCallLimit);
  return { used, limit, reached: used >= limit };
}

/** Calls used this month and whether one more is allowed. Read-only. */
export async function usageOf(
  ctx: Ctx,
  row: repo.SettingsRow,
): Promise<{ used: number; reached: boolean }> {
  const used = await repo.countCallsThisMonth(ctx, ctx.clock.today());
  return { used, reached: used >= row.monthlyCallLimit };
}

export async function runCall<Result>(
  ctx: Ctx,
  deps: AiDeps,
  row: repo.SettingsRow,
  spec: CallSpec<Result>,
): Promise<CallOutcome<Result>> {
  await repo.lockCalls(ctx);
  if (spec.purpose !== 'connection_test') {
    const { used, reached } = await usageOf(ctx, row);
    if (reached) return { status: 'limit_reached', limit: row.monthlyCallLimit, used };
  }
  if (spec.inboxAutomatic === true) {
    const share = await inboxShareOf(ctx, row);
    if (share.reached) return { status: 'share_used', limit: share.limit, used: share.used };
  }

  const record = (
    status: 'ok' | 'refused' | 'truncated' | 'invalid' | 'failed',
    failureKind: AiFailureKind | null,
    usage: { inputTokens: number; outputTokens: number },
    durationMs: number,
  ) =>
    repo.insertCall(ctx, {
      purpose: spec.purpose,
      provider: row.provider,
      model: row.model,
      subject: spec.subject,
      status,
      failureKind,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      durationMs,
      occurredAt: ctx.clock.now(),
      inboxAutomatic: spec.inboxAutomatic === true,
    });
  const none = { inputTokens: 0, outputTokens: 0 };

  const apiKey = await openKey(ctx, row);
  if (apiKey === null) {
    const failure: AiFailureKind = row.apiKeyEnc === null ? 'key_missing' : 'secret_unreadable';
    return { status: 'failed', failure, callId: await record('failed', failure, none, 0) };
  }

  const started = performance.now();
  const elapsed = () => Math.max(0, Math.round(performance.now() - started));
  let outcome: AiRunResult<Result>;
  try {
    const provider = deps.providerFor({ apiKey, baseUrl: row.baseUrl });
    outcome = await spec.run(provider);
  } catch (error) {
    // Only the kind is kept – never a message of the provider, which could echo the request.
    const failure: AiFailureKind = error instanceof AiProviderError ? error.kind : 'unknown';
    return { status: 'failed', failure, callId: await record('failed', failure, none, elapsed()) };
  }
  const callId = await record(outcome.status, null, outcome.usage, elapsed());
  return outcome.status === 'ok'
    ? { status: 'ok', result: outcome.result, callId }
    : { status: outcome.status, callId };
}
