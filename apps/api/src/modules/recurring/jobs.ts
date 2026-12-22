// The jobs of the recurring module. Every hour `recurring.schedule` looks for templates with a
// date due and queues `recurring.run_template` for each – one transaction per template, so one
// template's trouble never holds up another. Running more often than daily is harmless: a date is
// billed once (R-ABO-05), and a server that was off catches up within the hour (R-ABO-06).
import { idSchema } from '@billjack/contracts';
import { z } from 'zod';
import type { WorkspaceJob } from '../../kernel/index.ts';
import { dueTemplateIds, runDueDates, type RecurringDeps } from './runner.ts';

export const runTemplateJobSchema = z.object({ templateId: idSchema });
export type RunTemplateJobData = z.infer<typeof runTemplateJobSchema>;

/** Minute 7 of every hour, Europe/Berlin. */
export const SCHEDULE_CRON = '7 * * * *';

export function createRecurringJobs(deps: RecurringDeps) {
  const runTemplate: WorkspaceJob<RunTemplateJobData> = {
    name: 'recurring.run_template',
    scope: 'workspace',
    schema: runTemplateJobSchema,
    retryLimit: 3,
    handle: (ctx, data) => runDueDates(ctx, deps, data.templateId),
  };
  const schedule: WorkspaceJob<Record<string, never>> = {
    name: 'recurring.schedule',
    scope: 'workspace',
    schema: z.object({}).strict(),
    cron: SCHEDULE_CRON,
    handle: async (ctx) => {
      for (const templateId of await dueTemplateIds(ctx)) {
        // One pending job per template; the template lock makes a second one a no-op anyway.
        await ctx.enqueue(runTemplate, { templateId }, { singletonKey: templateId });
      }
    },
  };
  return { runTemplate, schedule };
}
