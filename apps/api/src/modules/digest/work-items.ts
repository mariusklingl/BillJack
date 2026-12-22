// What the brief puts on the worklist "Zu erledigen": a brief that could not
// be sent – only for the person it was meant for, and only while the brief is switched on.
import type { WorkItem } from '@billjack/contracts';
import { MAX_DIGEST_ATTEMPTS } from '@billjack/contracts';
import { defineWorkItems, type Ctx } from '../../kernel/index.ts';
import * as repo from './repo.ts';

async function failedItems(ctx: Ctx): Promise<WorkItem[]> {
  // A job (which has no person) and an entry for somebody else never show up here.
  if (ctx.actor.kind === 'job') return [];
  const setting = await repo.findSetting(ctx, ctx.actor.userId);
  if (!setting?.enabled) return [];
  const run = await repo.latestRun(ctx, ctx.actor.userId);
  if (run?.status !== 'failed') return [];
  const again = run.attempts < MAX_DIGEST_ATTEMPTS;
  return [
    {
      key: `digest.failed:${run.period}`,
      kind: 'digest_failed',
      severity: 'warning',
      title: 'Wochenbrief konnte nicht gesendet werden',
      detail:
        run.failure === 'mail_unavailable'
          ? 'Auf diesem Server ist kein Mailversand eingerichtet.'
          : again
            ? 'Der Mailserver hat die Nachricht nicht angenommen. BillJack versucht es morgen erneut.'
            : 'Der Mailserver hat die Nachricht mehrfach nicht angenommen.',
      href: '/profile/notifications',
    },
  ];
}

export const failedDigestItems = defineWorkItems({
  key: 'digest.failed',
  label: 'Wochenbrief',
  load: failedItems,
});
