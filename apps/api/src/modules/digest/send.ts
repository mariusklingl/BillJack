// The two jobs of the brief. `digest.plan` (daily, 06:00) decides per workspace who is due today
// and queues `digest.send` for each; `digest.send` builds and sends one brief and records the
// outcome. A brief is recorded once per person and period (`UNIQUE(workspace, user, period)`),
// so a second run – a retried job, a restarted worker – sends nothing twice. A failed brief is
// tried again on the following days, `MAX_DIGEST_ATTEMPTS` times in all.
import {
  digestEvents,
  digestPeriodSchema,
  idSchema,
  MAX_DIGEST_ATTEMPTS,
  type DigestFailure,
} from '@billjack/contracts';
import { digestPeriodKey, isDigestDue } from '@billjack/domain';
import { z } from 'zod';
import {
  deliverToMember,
  findMailableMember,
  MemberMailError,
  readingAs,
  systemMailConfigured,
  type Ctx,
  type WorkItemSource,
  type WorkspaceJob,
} from '../../kernel/index.ts';
import { digestFor } from './mail.ts';
import * as repo from './repo.ts';

export const sendJobSchema = z.object({ userId: idSchema, period: digestPeriodSchema });
export type SendJobData = z.infer<typeof sendJobSchema>;

/** 06:00 every day, Europe/Berlin (the clock of the job is the one of the workspace). */
export const PLAN_CRON = '0 6 * * *';

export type SourcesOf = () => readonly WorkItemSource[];

async function record(
  ctx: Ctx,
  userId: string,
  period: string,
  previous: repo.RunRow | undefined,
  outcome: repo.Outcome,
): Promise<void> {
  const row = previous
    ? await repo.retryRun(ctx, previous, outcome)
    : await repo.insertRun(ctx, userId, period, outcome);
  if (outcome.status === 'sent') {
    await ctx.emit(
      digestEvents.DigestSent,
      { userId, period, points: outcome.points ?? 0 },
      { entity: { type: 'digest_run', id: row.id }, summary: 'Wochenbrief gesendet' },
    );
  } else if (outcome.status === 'failed' && outcome.failure !== null) {
    await ctx.emit(
      digestEvents.DigestFailed,
      { userId, period, failure: outcome.failure },
      {
        entity: { type: 'digest_run', id: row.id },
        summary: 'Wochenbrief konnte nicht gesendet werden',
      },
    );
  }
}

const failed = (failure: DigestFailure): repo.Outcome => ({
  status: 'failed',
  failure,
  points: null,
});

/** Builds and sends the brief of one person for one period and records what happened. */
export async function sendDigest(ctx: Ctx, sources: SourcesOf, data: SendJobData): Promise<void> {
  const { userId, period } = data;
  // Locks the setting: the same brief is never built twice at once.
  const setting = await repo.lockSetting(ctx, userId);
  if (!setting?.enabled) return;
  const previous = await repo.findRun(ctx, userId, period);
  if (previous && (previous.status !== 'failed' || previous.attempts >= MAX_DIGEST_ATTEMPTS)) {
    return;
  }
  // Checked now, not only when planned: a person locked or removed since gets nothing.
  const member = await findMailableMember(ctx, userId);
  if (!member) return;
  if (!systemMailConfigured(ctx)) {
    await record(ctx, userId, period, previous, failed('mail_unavailable'));
    return;
  }
  // As the person sees the worklist – never with the rights of the job.
  const mail = await digestFor(readingAs(ctx, member), sources(), setting);
  if (mail.points === 0 && !setting.sendEmpty) {
    await record(ctx, userId, period, previous, {
      status: 'skipped_empty',
      failure: null,
      points: 0,
    });
    return;
  }
  try {
    await deliverToMember(ctx, userId, {
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    });
  } catch (error) {
    if (!(error instanceof MemberMailError) || error.reason === 'not_a_member') return;
    await record(
      ctx,
      userId,
      period,
      previous,
      failed(error.reason === 'not_configured' ? 'mail_unavailable' : 'delivery_failed'),
    );
    return;
  }
  await record(ctx, userId, period, previous, {
    status: 'sent',
    failure: null,
    points: mail.points,
  });
}

/** Who is due today (or failed earlier in the current period and is tried again). */
export async function planDigests(ctx: Ctx, send: WorkspaceJob<SendJobData>): Promise<void> {
  const today = ctx.clock.today();
  for (const setting of await repo.enabledSettings(ctx)) {
    const period = digestPeriodKey(setting.cadence, today);
    const run = await repo.findRun(ctx, setting.userId, period);
    const retry = run?.status === 'failed' && run.attempts < MAX_DIGEST_ATTEMPTS;
    const first = run === undefined && isDigestDue(setting, today);
    if (!retry && !first) continue;
    await ctx.enqueue(
      send,
      { userId: setting.userId, period },
      { singletonKey: `${ctx.workspaceId}:${setting.userId}:${period}` },
    );
  }
}

export function createDigestJobs(sources: SourcesOf) {
  const send: WorkspaceJob<SendJobData> = {
    name: 'digest.send',
    scope: 'workspace',
    schema: sendJobSchema,
    retryLimit: 2,
    handle: (ctx, data) => sendDigest(ctx, sources, data),
  };
  const plan: WorkspaceJob<Record<string, never>> = {
    name: 'digest.plan',
    scope: 'workspace',
    schema: z.object({}).strict(),
    cron: PLAN_CRON,
    handle: (ctx) => planDigests(ctx, send),
  };
  return { plan, send };
}
