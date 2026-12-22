// What other modules may use from recurring: the entries for the worklist "Zu erledigen"
// (R-ABO-04, R-ABO-06).
import type { RecurringAttentionItem } from '@billjack/contracts';
import type { Ctx } from '../../kernel/index.ts';
import { addDays } from '@billjack/domain';
import { attentionItems } from './attention.ts';
import * as repo from './repo.ts';
import { contentOf } from './templates.ts';

/**
 * What needs a person, oldest date first: runs waiting for a person, failed runs, invoices that
 * stayed a draft (could not be finalized or sent), runs made up later than planned – and
 * templates with more missed dates than one job run makes up. Acknowledged runs are left out.
 */
export function listAttention(ctx: Ctx): Promise<RecurringAttentionItem[]> {
  return attentionItems(ctx);
}

export interface UpcomingRun {
  readonly templateId: string;
  readonly nextRunDate: string;
  readonly recipientName: string | null;
  readonly grossCents: number;
}

/**
 * Recurring invoices that come due from today on for `days` days (DSH-07): active templates by
 * their next date, earliest first, at most `limit` (default 10).
 */
export async function listUpcoming(
  ctx: Ctx,
  options: { readonly days: number; readonly limit?: number },
): Promise<UpcomingRun[]> {
  const today = ctx.clock.today();
  const rows = await repo.upcomingTemplates(
    ctx,
    today,
    addDays(today, options.days),
    Math.min(Math.max(options.limit ?? 10, 1), 100),
  );
  return rows.flatMap((row) =>
    row.nextRunDate === null
      ? []
      : [
          {
            templateId: row.id,
            nextRunDate: row.nextRunDate,
            recipientName: contentOf(row).recipient?.name ?? null,
            grossCents: row.grossCents,
          },
        ],
  );
}
