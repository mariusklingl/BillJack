// Running a template (REC-05, REC-06, REC-08; R-ABO-03 … R-ABO-08).
//
// Exactly once: a run first claims its date (`UNIQUE(template_id, period_start)`), the job holds
// the template with `FOR UPDATE SKIP LOCKED`, and the invoices table refuses a second invoice of
// the same template and date. Two jobs on the same day therefore make one invoice.
//
// Every step after the claim runs in a savepoint: when creating, finalizing or queuing fails,
// only that step is undone and the run records how far it got – the template still moves on, the
// failure stays visible and can be tried again. Sending needs everything R-ABO-04 names; if
// something is missing the invoice stays a draft and the run says why.
import {
  RECURRING_MAX_CATCH_UP,
  recurringEvents,
  type InvoiceDraftContent,
  type RecurringRun,
  type RecurringRunIssue,
  type RecurringRunOutcome,
} from '@billjack/contracts';
import { dateAfter, dueRuns, isBilledAlready, servicePeriodOf } from '@billjack/domain';
import { notFound, type Ctx } from '../../kernel/index.ts';
import { getBillingRecipient } from '../contacts/public.ts';
import { canAutoSend, sendDocument } from '../delivery/public.ts';
import {
  createRecurringDraft,
  finalizeDraft,
  getInvoice,
  type InvoicesDeps,
} from '../invoices/public.ts';
import {
  endedError,
  errorCodeOf,
  noFurtherDateError,
  runNotDoneError,
  runNotOpenError,
  statusError,
} from './errors.ts';
import { automaticMail } from './mail.ts';
import * as repo from './repo.ts';
import { contentOf, endTemplateRow, requireTemplateRow, scheduleOf } from './templates.ts';

export interface RecurringDeps {
  /** The PDF renderer of the invoices module; its default when absent. */
  readonly invoices?: InvoicesDeps;
}

/** Runs `step` in a savepoint: a failure undoes the step only and is returned, not thrown. */
async function attempt<T>(
  ctx: Ctx,
  step: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; code: string }> {
  try {
    // A nested transaction of the unit's transaction is a savepoint on the same connection, so
    // everything `step` writes through `ctx` – events and jobs included – is undone with it.
    const value = await ctx.db.transaction(() => step());
    return { ok: true, value };
  } catch (error) {
    return { ok: false, code: errorCodeOf(error) };
  }
}

const auditEntity = (templateId: string) => ({ type: 'recurring_template', id: templateId });
const prefix = (ctx: Ctx): string => (ctx.actor.kind === 'job' ? 'Automatik: ' : '');

/** The draft content of a run: the template's content, today's date, the planned period. */
async function draftContent(
  ctx: Ctx,
  template: repo.TemplateRow,
  run: repo.RunRow,
): Promise<InvoiceDraftContent> {
  const content = contentOf(template);
  // The address of the contact as of now, not the copy the editor saw (plan: recipient snapshot).
  const contact = await getBillingRecipient(ctx, template.contactId);
  const period = run.servicePeriodStart !== null && run.servicePeriodEnd !== null;
  return {
    ...content,
    contactId: template.contactId,
    recipient: {
      name: contact.name,
      contactPerson: contact.contactPerson,
      addressLines: contact.addressLines.slice(0, 5),
      country: contact.country,
      vatId: contact.vatId,
      number: contact.number,
    },
    // R-ABO-06: the invoice date is the day it is really created; the period is the planned one.
    invoiceDate: ctx.clock.today(),
    serviceDate: period ? null : run.periodStart,
    servicePeriodStart: period ? run.servicePeriodStart : null,
    servicePeriodEnd: period ? run.servicePeriodEnd : null,
  };
}

interface Progress {
  readonly invoiceId: string;
  readonly outcome: RecurringRunOutcome;
  readonly issue: RecurringRunIssue | null;
  readonly errorCode: string | null;
  readonly mailMessageId: string | null;
}

/**
 * Takes a created draft as far as the stage allows (R-ABO-03, R-ABO-04). `draft` stays; sending
 * is checked before finalizing, so an invoice that cannot be sent stays a draft.
 */
async function advance(
  ctx: Ctx,
  deps: RecurringDeps,
  template: repo.TemplateRow,
  invoiceId: string,
  revision: number,
): Promise<Progress> {
  const draft: Progress = {
    invoiceId,
    outcome: 'draft',
    issue: null,
    errorCode: null,
    mailMessageId: null,
  };
  if (template.automation !== 'finalize' && template.automation !== 'finalize_and_send') {
    return draft;
  }
  const send = template.automation === 'finalize_and_send';
  if (send && !(await canAutoSend(ctx, template.contactId))) {
    return { ...draft, issue: 'send_blocked', errorCode: 'RECURRING_AUTO_SEND_NOT_POSSIBLE' };
  }
  const finalized = await attempt(ctx, () =>
    finalizeDraft(
      ctx,
      invoiceId,
      { revision, acknowledge: { thresholdExceeded: false, dateBeforeLastReason: null } },
      deps.invoices,
    ),
  );
  if (!finalized.ok) return { ...draft, issue: 'finalize_blocked', errorCode: finalized.code };
  const done: Progress = { ...draft, outcome: 'finalized' };
  if (!send) return done;

  const queued = await attempt(ctx, async () => {
    const mail = await automaticMail(
      ctx,
      finalized.value,
      template.mailSubject !== null && template.mailBody !== null
        ? { subject: template.mailSubject, body: template.mailBody }
        : null,
    );
    if (mail === null) return null;
    return sendDocument(ctx, {
      entity: { type: 'invoice', id: invoiceId },
      to: [mail.to],
      subject: mail.subject,
      body: mail.body,
    });
  });
  if (!queued.ok) return { ...done, issue: 'send_blocked', errorCode: queued.code };
  if (queued.value === null) {
    return { ...done, issue: 'send_blocked', errorCode: 'RECURRING_AUTO_SEND_NOT_POSSIBLE' };
  }
  return { ...done, outcome: 'queued', mailMessageId: queued.value.id };
}

/**
 * Creates the invoice of a claimed (or waiting, or failed) run. `manualDraft`: a person started it
 * – it ends as a draft whatever the stage, and a failure is thrown, so the request
 * changes nothing. Otherwise a failure is recorded at the run.
 */
async function produce(
  ctx: Ctx,
  deps: RecurringDeps,
  template: repo.TemplateRow,
  run: repo.RunRow,
  options: { readonly manualDraft: boolean; readonly nextRunDate: string | null },
): Promise<void> {
  const created = options.manualDraft
    ? {
        ok: true as const,
        value: await createRecurringDraft(ctx, await draftContent(ctx, template, run), {
          templateId: template.id,
          periodStart: run.periodStart,
        }),
      }
    : await attempt(ctx, async () =>
        createRecurringDraft(ctx, await draftContent(ctx, template, run), {
          templateId: template.id,
          periodStart: run.periodStart,
        }),
      );
  const base = {
    runId: run.id,
    templateId: template.id,
    periodStart: run.periodStart,
    caughtUp: run.caughtUp,
    trigger: run.trigger,
    nextRunDate: options.nextRunDate,
  };
  if (!created.ok) {
    await repo.updateRun(ctx, run.id, {
      status: 'failed',
      errorCode: created.code,
      completedAt: ctx.clock.now(),
    });
    await ctx.emit(
      recurringEvents.RecurringRunFailed,
      { ...base, errorCode: created.code },
      {
        entity: auditEntity(template.id),
        summary: `${prefix(ctx)}Abo ${template.id}: Rechnung für ${run.periodStart} nicht erzeugt`,
      },
    );
    return;
  }
  const progress = options.manualDraft
    ? {
        invoiceId: created.value.id,
        outcome: 'draft' as const,
        issue: null,
        errorCode: null,
        mailMessageId: null,
      }
    : await advance(ctx, deps, template, created.value.id, created.value.revision);
  await repo.updateRun(ctx, run.id, {
    status: 'created',
    outcome: progress.outcome,
    issue: progress.issue,
    errorCode: progress.errorCode,
    invoiceId: progress.invoiceId,
    mailMessageId: progress.mailMessageId,
    completedAt: ctx.clock.now(),
  });
  await ctx.emit(
    recurringEvents.RecurringRunCompleted,
    {
      ...base,
      invoiceId: progress.invoiceId,
      outcome: progress.outcome,
      issue: progress.issue,
      errorCode: progress.errorCode,
    },
    {
      entity: auditEntity(template.id),
      summary: `${prefix(ctx)}Abo ${template.id}: Rechnung für ${run.periodStart} erzeugt`,
    },
  );
}

/**
 * R-ABO-05: a claimed date whose service period the template has billed already is skipped, not
 * billed – recorded at the run (`RECURRING_PERIOD_ALREADY_BILLED`) and put on the worklist until
 * a person has seen it. The database refuses a second invoice for such a period as well.
 */
async function skipBilledPeriod(
  ctx: Ctx,
  template: repo.TemplateRow,
  run: repo.RunRow,
): Promise<void> {
  await repo.updateRun(ctx, run.id, {
    status: 'skipped',
    errorCode: 'RECURRING_PERIOD_ALREADY_BILLED',
    completedAt: ctx.clock.now(),
  });
  await ctx.emit(
    recurringEvents.RecurringRunSkipped,
    { runId: run.id, templateId: template.id, periodStart: run.periodStart },
    {
      entity: auditEntity(template.id),
      summary: `${prefix(ctx)}Abo ${template.id}: ${run.periodStart} übersprungen, Zeitraum schon abgerechnet`,
    },
  );
}

/** One scheduled date: claim it, then wait for a person (`remind`) or create the invoice. */
async function runDate(
  ctx: Ctx,
  deps: RecurringDeps,
  template: repo.TemplateRow,
  date: string,
  nextRunDate: string | null,
): Promise<void> {
  const schedule = scheduleOf(template);
  const period = servicePeriodOf(schedule, date);
  const billed = isBilledAlready(schedule, date, await repo.billedUntil(ctx, template.id));
  const run = await repo.claimRun(ctx, {
    templateId: template.id,
    periodStart: date,
    servicePeriodStart: period?.start ?? null,
    servicePeriodEnd: period?.end ?? null,
    caughtUp: date < ctx.clock.today(),
    trigger: 'schedule',
  });
  if (!run) return; // R-ABO-05: this date has its run already.
  if (billed) {
    await skipBilledPeriod(ctx, template, run);
    return;
  }
  if (template.automation === 'remind') {
    await ctx.emit(
      recurringEvents.RecurringRunDue,
      {
        runId: run.id,
        templateId: template.id,
        periodStart: date,
        caughtUp: run.caughtUp,
        nextRunDate,
      },
      {
        entity: auditEntity(template.id),
        summary: `${prefix(ctx)}Abo ${template.id}: Rechnung für ${date} erstellbereit`,
      },
    );
    return;
  }
  await produce(ctx, deps, template, run, { manualDraft: false, nextRunDate });
}

/**
 * The job's work for one template: every date due up to today, made up if missed (R-ABO-06, at
 * most `RECURRING_MAX_CATCH_UP`), then the template moves on – or ends after its end date
 * (R-ABO-08). A template another transaction holds is skipped: that one does the work.
 */
export async function runDueDates(
  ctx: Ctx,
  deps: RecurringDeps,
  templateId: string,
): Promise<void> {
  const template = await repo.findTemplate(ctx, templateId, 'skip');
  if (!template || template.status !== 'active') return;
  const today = ctx.clock.today();
  if (template.nextRunDate === null) {
    if (template.endDate !== null && template.endDate < today) {
      await endTemplateRow(ctx, template, 'end_date');
    }
    return;
  }
  const due = dueRuns(scheduleOf(template), template.nextRunDate, today, RECURRING_MAX_CATCH_UP);
  if (due.dates.length === 0) return;
  for (const [index, date] of due.dates.entries()) {
    await runDate(ctx, deps, template, date, due.dates[index + 1] ?? due.next);
  }
  await repo.updateTemplate(ctx, template.id, {
    nextRunDate: due.next,
    lastPeriodStart: due.dates.at(-1) ?? template.lastPeriodStart,
  });
  if (due.next === null && template.endDate !== null && template.endDate < today) {
    await endTemplateRow(ctx, template, 'end_date');
  }
}

/** The templates of the workspace that have a date due (or their end date passed). */
export function dueTemplateIds(ctx: Ctx): Promise<string[]> {
  return repo.dueTemplateIds(ctx, ctx.clock.today());
}

// ── what a person starts ────────────────────────────────────────────────────────────────────

const RUN_HISTORY_LIMIT = 120;

export async function runOf(ctx: Ctx, row: repo.RunRow): Promise<RecurringRun> {
  const invoice = row.invoiceId === null ? null : await getInvoice(ctx, row.invoiceId);
  return {
    id: row.id,
    templateId: row.templateId,
    periodStart: row.periodStart,
    servicePeriodStart: row.servicePeriodStart,
    servicePeriodEnd: row.servicePeriodEnd,
    status: row.status,
    outcome: row.outcome,
    issue: row.issue,
    errorCode: row.errorCode,
    caughtUp: row.caughtUp,
    trigger: row.trigger,
    invoiceId: row.invoiceId,
    invoiceNumber: invoice?.number ?? null,
    invoiceStatus: invoice?.status ?? null,
    mailMessageId: row.mailMessageId,
    createdAt: row.createdAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
    acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
  };
}

async function requireRun(ctx: Ctx, id: string): Promise<repo.RunRow> {
  const row = await repo.findRun(ctx, id);
  if (!row) throw notFound('Recurring run');
  return row;
}

/** `GET /recurring/:id/runs` – newest date first. */
export async function listRunsOf(ctx: Ctx, templateId: string): Promise<RecurringRun[]> {
  await requireTemplateRow(ctx, templateId);
  const items: RecurringRun[] = [];
  for (const row of await repo.listRuns(ctx, templateId, RUN_HISTORY_LIMIT)) {
    items.push(await runOf(ctx, row));
  }
  return items;
}

/**
 * `POST /recurring/:id/generate` ("Jetzt erzeugen", REC-06): the oldest waiting date, else the
 * next scheduled one – as a draft (what a person starts is sent through the dialog). The
 * schedule moves on, so the job never bills that date again.
 */
export async function generateNow(
  ctx: Ctx,
  deps: RecurringDeps,
  templateId: string,
): Promise<RecurringRun> {
  const template = await requireTemplateRow(ctx, templateId, 'wait');
  if (template.status !== 'active') {
    throw template.status === 'ended' ? endedError() : statusError();
  }
  const waiting = await repo.oldestDueRun(ctx, templateId);
  if (waiting) {
    await produce(ctx, deps, template, waiting, {
      manualDraft: true,
      nextRunDate: template.nextRunDate,
    });
    return runOf(ctx, await requireRun(ctx, waiting.id));
  }
  const date = template.nextRunDate;
  if (date === null) throw noFurtherDateError();
  const schedule = scheduleOf(template);
  const period = servicePeriodOf(schedule, date);
  const billed = isBilledAlready(schedule, date, await repo.billedUntil(ctx, templateId));
  const run = await repo.claimRun(ctx, {
    templateId,
    periodStart: date,
    servicePeriodStart: period?.start ?? null,
    servicePeriodEnd: period?.end ?? null,
    caughtUp: false,
    trigger: 'manual',
  });
  // The template is locked and its next date never has a run yet.
  if (!run) throw new Error('The next date of the template has a run already');
  const next = dateAfter(schedule, date);
  // R-ABO-05: a period billed already is skipped here too; the answer shows the skipped run.
  if (billed) await skipBilledPeriod(ctx, template, run);
  else await produce(ctx, deps, template, run, { manualDraft: true, nextRunDate: next });
  await repo.updateTemplate(ctx, templateId, { nextRunDate: next, lastPeriodStart: date });
  if (next === null && template.endDate !== null && template.endDate < ctx.clock.today()) {
    await endTemplateRow(ctx, template, 'end_date');
  }
  return runOf(ctx, await requireRun(ctx, run.id));
}

/** A waiting or failed run, with its template locked first (same order as the job). */
async function openRun(ctx: Ctx, runId: string) {
  const found = await requireRun(ctx, runId);
  const template = await requireTemplateRow(ctx, found.templateId, 'wait');
  const run = await repo.findRun(ctx, runId, { lock: true });
  if (!run) throw notFound('Recurring run');
  if (run.status !== 'due' && run.status !== 'failed') throw runNotOpenError();
  return { template, run };
}

/** `POST /recurring/runs/:runId/generate` – a waiting date, or a failed one again, as a draft. */
export async function generateRun(
  ctx: Ctx,
  deps: RecurringDeps,
  runId: string,
): Promise<RecurringRun> {
  const { template, run } = await openRun(ctx, runId);
  await produce(ctx, deps, template, run, {
    manualDraft: true,
    nextRunDate: template.nextRunDate,
  });
  return runOf(ctx, await requireRun(ctx, runId));
}

/** `POST /recurring/runs/:runId/skip` – this date is not billed. */
export async function skipRun(ctx: Ctx, runId: string): Promise<RecurringRun> {
  const { template, run } = await openRun(ctx, runId);
  await repo.updateRun(ctx, runId, {
    status: 'skipped',
    errorCode: null,
    completedAt: ctx.clock.now(),
  });
  await ctx.emit(
    recurringEvents.RecurringRunSkipped,
    { runId, templateId: template.id, periodStart: run.periodStart },
    {
      entity: auditEntity(template.id),
      summary: `Abo ${template.id}: ${run.periodStart} übersprungen`,
    },
  );
  return runOf(ctx, await requireRun(ctx, runId));
}

/** `POST /recurring/runs/:runId/acknowledge` – what the run reported was seen. */
export async function acknowledgeRun(ctx: Ctx, runId: string): Promise<RecurringRun> {
  const run = await repo.findRun(ctx, runId, { lock: true });
  if (!run) throw notFound('Recurring run');
  // A created run, or one skipped because its period was billed already (R-ABO-05).
  const skippedAsBilled = run.status === 'skipped' && run.errorCode !== null;
  if (run.status !== 'created' && !skippedAsBilled) throw runNotDoneError();
  if (run.acknowledgedAt === null) {
    await repo.updateRun(ctx, runId, { acknowledgedAt: ctx.clock.now() });
    await ctx.emit(
      recurringEvents.RecurringRunAcknowledged,
      { runId, templateId: run.templateId },
      {
        entity: auditEntity(run.templateId),
        summary: `Abo ${run.templateId}: Hinweis zu ${run.periodStart} gesehen`,
      },
    );
  }
  return runOf(ctx, await requireRun(ctx, runId));
}
