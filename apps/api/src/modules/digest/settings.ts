// The setting of the signed-in person and the probe mail. A person changes only their own
// setting; the role "Lesen" may too – the brief shows them what they may see anyway.
import {
  DEFAULT_DIGEST_SETTINGS,
  DIGEST_PROBE_INTERVAL_SECONDS,
  digestEvents,
  digestSettingsSchema,
  type DigestSettings,
  type DigestSettingsInput,
} from '@billjack/contracts';
import {
  AppError,
  conflict,
  enqueueToMember,
  systemMailConfigured,
  type Ctx,
  type WorkItemSource,
} from '../../kernel/index.ts';
import { digestFor } from './mail.ts';
import { personOf } from './person.ts';
import * as repo from './repo.ts';

export const MAIL_UNAVAILABLE = 'DIGEST_MAIL_UNAVAILABLE';

const mailUnavailable = (): AppError =>
  conflict(MAIL_UNAVAILABLE, 'No mail server is set up on this instance');

function inputOf(row: repo.SettingRow | undefined): DigestSettingsInput {
  if (!row) return DEFAULT_DIGEST_SETTINGS;
  return {
    enabled: row.enabled,
    cadence: row.cadence,
    weekday: row.weekday,
    withAmounts: row.withAmounts,
    sendEmpty: row.sendEmpty,
  };
}

/** What the page shows; reads only – a person who never saved anything sees the defaults. */
export async function getSettings(ctx: Ctx): Promise<DigestSettings> {
  const userId = personOf(ctx);
  const row = await repo.findSetting(ctx, userId);
  const run = await repo.latestRun(ctx, userId);
  return digestSettingsSchema.parse({
    ...inputOf(row),
    mailAvailable: systemMailConfigured(ctx),
    lastRun: run
      ? {
          period: run.period,
          status: run.status,
          failure: run.failure,
          ranAt: run.ranAt.toISOString(),
        }
      : null,
    updatedAt: row ? row.updatedAt.toISOString() : null,
  });
}

export async function saveSettings(ctx: Ctx, input: DigestSettingsInput): Promise<DigestSettings> {
  const userId = personOf(ctx);
  // Switching on without a mail server would promise something that never arrives.
  if (input.enabled && !systemMailConfigured(ctx)) throw mailUnavailable();
  const before = inputOf(await repo.lockSetting(ctx, userId));
  const row = await repo.upsertSetting(ctx, userId, input);
  const diff = Object.fromEntries(
    (Object.keys(input) as (keyof DigestSettingsInput)[])
      .filter((key) => before[key] !== input[key])
      .map((key) => [key, { from: before[key], to: input[key] }]),
  );
  if (Object.keys(diff).length > 0) {
    await ctx.emit(
      digestEvents.DigestSettingsChanged,
      { userId, enabled: input.enabled, cadence: input.cadence, withAmounts: input.withAmounts },
      {
        entity: { type: 'digest_settings', id: row.id },
        summary: input.enabled ? 'Wochenbrief eingestellt' : 'Wochenbrief ausgeschaltet',
        diff,
      },
    );
  }
  return getSettings(ctx);
}

/**
 * Sends the person the brief as it looks now – through the same way as the real one, but it is
 * no run and uses no period. At most once a minute; the mail is queued (the request does not talk
 * to the mail server).
 */
export async function sendProbe(
  ctx: Ctx,
  sources: readonly WorkItemSource[],
): Promise<{ queued: true }> {
  const userId = personOf(ctx);
  if (!systemMailConfigured(ctx)) throw mailUnavailable();
  // The row carries the rate limit; it is created (switched off) for a person who never saved.
  const existing = await repo.lockSetting(ctx, userId);
  const setting = existing ?? (await repo.upsertSetting(ctx, userId, DEFAULT_DIGEST_SETTINGS));
  const last = setting.lastProbeAt;
  if (last) {
    const waited = (ctx.clock.now().getTime() - last.getTime()) / 1000;
    if (waited < DIGEST_PROBE_INTERVAL_SECONDS) {
      throw new AppError(429, 'RATE_LIMITED', 'A probe mail was sent a moment ago', {
        retryAfterSeconds: Math.ceil(DIGEST_PROBE_INTERVAL_SECONDS - waited),
      });
    }
  }
  const mail = await digestFor(ctx, sources, setting, { probe: true });
  await enqueueToMember(ctx, userId, { subject: mail.subject, text: mail.text, html: mail.html });
  await repo.touchProbe(ctx, userId);
  return { queued: true };
}
