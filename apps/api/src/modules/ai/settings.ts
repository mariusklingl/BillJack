// The AI settings of a workspace: model, optional base address, the
// provider key, one switch per capability, the agreement to the transfer of data and the monthly
// limit. The key is sealed with the kernel's keyring at once and never leaves the server again:
// answers, events, audit entries, logs and error messages say only whether one is stored and its
// last four characters (docs/security.md §5). Every change of key, model or address clears
// the result of the last connection test; a changed address needs the agreement again.
import {
  aiEvents,
  DEFAULT_AI_MODEL,
  DEFAULT_AI_MONTHLY_CALL_LIMIT,
  type AiConnectionTestResponse,
  type AiFailureKind,
  type AiSettings,
  type SaveAiSettingsRequest,
} from '@billjack/contracts';
import { NetTargetError, resolveHost, secrets, type Ctx } from '../../kernel/index.ts';
import { failureOf, runCall } from './calls.ts';
import type { AiDeps } from './deps.ts';
import { baseUrlRejected, consentRequired, keyMissing } from './errors.ts';
import { KEY_PURPOSE } from './key.ts';
import * as repo from './repo.ts';

/** The address the agreement is bound to: the base address, or the provider's own one. */
export const consentTargetOf = (baseUrl: string | null): string => baseUrl ?? 'default';

/** The agreement holds for the address the settings point to now. */
export const hasConsent = (row: repo.SettingsRow): boolean =>
  row.consentGivenAt !== null && row.consentTarget === consentTargetOf(row.baseUrl);

const INITIAL: repo.SettingsValues = {
  provider: 'anthropic',
  model: DEFAULT_AI_MODEL,
  baseUrl: null,
  apiKeyEnc: null,
  apiKeyKeyVersion: null,
  apiKeyLast4: null,
  enabledCapabilities: [],
  consentTarget: null,
  consentGivenAt: null,
  consentGivenBy: null,
  monthlyCallLimit: DEFAULT_AI_MONTHLY_CALL_LIMIT,
  verifiedAt: null,
};

export function toSettings(row: repo.SettingsRow | null, calls: number, month: string): AiSettings {
  return {
    provider: row?.provider ?? 'anthropic',
    model: row?.model ?? DEFAULT_AI_MODEL,
    baseUrl: row?.baseUrl ?? null,
    hasKey: (row?.apiKeyEnc ?? null) !== null,
    keyLast4: row?.apiKeyLast4 ?? null,
    enabledCapabilities: row?.enabledCapabilities.filter(isCapability) ?? [],
    consentGivenAt: row && hasConsent(row) ? (row.consentGivenAt?.toISOString() ?? null) : null,
    monthlyCallLimit: row?.monthlyCallLimit ?? DEFAULT_AI_MONTHLY_CALL_LIMIT,
    usage: { month, calls },
    verifiedAt: row?.verifiedAt?.toISOString() ?? null,
    updatedAt: row?.updatedAt.toISOString() ?? null,
  };
}

const CAPABILITIES = new Set<string>([
  'receipt_extraction',
  'categorization',
  'match_assist',
  'text_draft',
]);
function isCapability(value: string): value is AiSettings['enabledCapabilities'][number] {
  return CAPABILITIES.has(value);
}

async function settingsOf(ctx: Ctx, row: repo.SettingsRow | null): Promise<AiSettings> {
  const today = ctx.clock.today();
  return toSettings(row, await repo.countCallsThisMonth(ctx, today), repo.monthOf(today));
}

/** `GET /ai/settings` – the defaults before the first save. Never writes. */
export async function getSettings(ctx: Ctx): Promise<AiSettings> {
  return settingsOf(ctx, await repo.findSettings(ctx));
}

/** Refuses a base address that does not resolve or points inside (SSRF, like the mailboxes). */
async function checkBaseUrl(deps: AiDeps, baseUrl: string): Promise<void> {
  try {
    await resolveHost(new URL(baseUrl).hostname, deps.policy, deps.lookup);
  } catch (error) {
    if (error instanceof NetTargetError) throw baseUrlRejected(error.kind);
    throw error;
  }
}

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && [...a].sort().join() === [...b].sort().join();

/**
 * `PUT /ai/settings`. Switching any capability on needs the agreement for the address: given
 * before for the same address, or now with `acceptDataTransfer` – otherwise
 * `AI_CONSENT_REQUIRED` and nothing changes. A change of the address drops the stored key.
 */
export async function saveSettings(
  ctx: Ctx,
  deps: AiDeps,
  input: SaveAiSettingsRequest,
): Promise<AiSettings> {
  if (input.baseUrl !== null) await checkBaseUrl(deps, input.baseUrl);
  const { row: before, created } = await repo.lockOrCreateSettings(ctx, INITIAL);

  const target = consentTargetOf(input.baseUrl);
  const consentHeld = before.consentGivenAt !== null && before.consentTarget === target;
  if (input.enabledCapabilities.length > 0 && !consentHeld && !input.acceptDataTransfer) {
    throw consentRequired();
  }
  const consentGiven = input.acceptDataTransfer && !consentHeld;
  const consent = consentHeld
    ? {}
    : input.acceptDataTransfer
      ? {
          consentTarget: target,
          consentGivenAt: ctx.clock.now(),
          consentGivenBy: repo.actorId(ctx),
        }
      : { consentTarget: null, consentGivenAt: null, consentGivenBy: null };

  const connectionChanged = before.model !== input.model || before.baseUrl !== input.baseUrl;
  // A stored key belongs to the address it was entered for. With another address the key is
  // dropped: otherwise saving a new address would be enough to have the key sent there.
  const keyDropped = before.baseUrl !== input.baseUrl && before.apiKeyEnc !== null;
  const after = await repo.updateSettings(ctx, before.id, {
    model: input.model,
    baseUrl: input.baseUrl,
    enabledCapabilities: [...input.enabledCapabilities],
    monthlyCallLimit: input.monthlyCallLimit,
    ...consent,
    ...(connectionChanged ? { verifiedAt: null } : {}),
    ...(keyDropped ? { apiKeyEnc: null, apiKeyKeyVersion: null, apiKeyLast4: null } : {}),
  });
  if (keyDropped) {
    await ctx.emit(
      aiEvents.AiKeyChanged,
      { change: 'removed' },
      {
        entity: { type: 'ai_settings', id: before.id },
        summary: 'KI-Schlüssel entfernt (Adresse des Anbieters geändert)',
      },
    );
  }

  const diff: Record<string, { from: unknown; to: unknown }> = {};
  if (!created) {
    if (before.model !== after.model) diff['model'] = { from: before.model, to: after.model };
    if (before.baseUrl !== after.baseUrl) {
      diff['baseUrl'] = { from: before.baseUrl, to: after.baseUrl };
    }
    if (!sameList(before.enabledCapabilities, after.enabledCapabilities)) {
      diff['enabledCapabilities'] = {
        from: before.enabledCapabilities,
        to: after.enabledCapabilities,
      };
    }
    if (before.monthlyCallLimit !== after.monthlyCallLimit) {
      diff['monthlyCallLimit'] = { from: before.monthlyCallLimit, to: after.monthlyCallLimit };
    }
  }
  await ctx.emit(
    aiEvents.AiSettingsSaved,
    {
      model: after.model,
      hasBaseUrl: after.baseUrl !== null,
      enabledCapabilities: after.enabledCapabilities.filter(isCapability),
      monthlyCallLimit: after.monthlyCallLimit,
      consentGiven,
    },
    {
      entity: { type: 'ai_settings', id: after.id },
      summary: consentGiven
        ? 'KI-Einstellungen gespeichert (Datenübermittlung zugestimmt)'
        : 'KI-Einstellungen gespeichert',
      ...(Object.keys(diff).length > 0 ? { diff } : {}),
    },
  );
  return settingsOf(ctx, after);
}

/** The last four characters, to recognise a key – never more. */
const last4 = (key: string): string => key.slice(-4);

/** `PUT /ai/settings/key` – stores the key sealed; it is never returned. */
export async function setKey(ctx: Ctx, apiKey: string): Promise<AiSettings> {
  const { row } = await repo.lockOrCreateSettings(ctx, INITIAL);
  const sealed = await secrets.seal(ctx, KEY_PURPOSE, apiKey);
  const after = await repo.updateSettings(ctx, row.id, {
    apiKeyEnc: sealed.ciphertext,
    apiKeyKeyVersion: sealed.keyVersion,
    apiKeyLast4: last4(apiKey),
    verifiedAt: null,
  });
  await ctx.emit(
    aiEvents.AiKeyChanged,
    { change: 'set' },
    // Neither the key nor any part of it is written to the log.
    { entity: { type: 'ai_settings', id: row.id }, summary: 'KI-Schlüssel hinterlegt' },
  );
  return settingsOf(ctx, after);
}

/** `DELETE /ai/settings/key` – removes the key; without a key nothing is sent any more. */
export async function removeKey(ctx: Ctx): Promise<AiSettings> {
  const row = await repo.findSettings(ctx, { lock: true });
  if (!row || row.apiKeyEnc === null) return settingsOf(ctx, row);
  const after = await repo.updateSettings(ctx, row.id, {
    apiKeyEnc: null,
    apiKeyKeyVersion: null,
    apiKeyLast4: null,
    verifiedAt: null,
  });
  await ctx.emit(
    aiEvents.AiKeyChanged,
    { change: 'removed' },
    { entity: { type: 'ai_settings', id: row.id }, summary: 'KI-Schlüssel entfernt' },
  );
  return settingsOf(ctx, after);
}

/**
 * `POST /ai/settings/test` – the smallest call (no data of the workspace, not counted against the
 * limit, recorded as `connection_test`). Success marks the settings verified, a failure clears
 * the mark. Never shows a text of the provider.
 */
export async function testConnection(ctx: Ctx, deps: AiDeps): Promise<AiConnectionTestResponse> {
  const row = await repo.findSettings(ctx, { lock: true });
  if (!row || row.apiKeyEnc === null) throw keyMissing();

  const outcome = await runCall(ctx, deps, row, {
    purpose: 'connection_test',
    subject: null,
    run: async (provider) => {
      const usage = await provider.ping(row.model);
      return { status: 'ok' as const, usage, result: null };
    },
  });
  const failure: AiFailureKind | null = failureOf(outcome);

  const ok = failure === null;
  const after = await repo.updateSettings(ctx, row.id, { verifiedAt: ok ? ctx.clock.now() : null });
  await ctx.emit(
    aiEvents.AiConnectionTested,
    { ok, failure },
    {
      entity: { type: 'ai_settings', id: row.id },
      summary: ok ? 'KI-Verbindung erfolgreich getestet' : 'Test der KI-Verbindung fehlgeschlagen',
    },
  );
  return { ok, failure, settings: await settingsOf(ctx, after) };
}
