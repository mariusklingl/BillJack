// Templates (REC-01 … REC-07): create, change, pause, resume, end, read and list. The dates come
// from `packages/domain` (R-ABO-01, R-ABO-02); a new or changed schedule starts with its first
// date from today on, so saving never bills the past. Running a template is `runner.ts`.
import {
  RECURRING_PREVIEW_COUNT,
  recurringContentSchema,
  recurringEvents,
  type RecurringContent,
  type RecurringListItem,
  type RecurringListQuery,
  type RecurringSummary,
  type RecurringTemplate,
  type RecurringTemplateInput,
  type UpdateRecurringTemplateRequest,
  recurringTemplateInputSchema,
  updateRecurringTemplateRequestSchema,
} from '@billjack/contracts';
import {
  calculateInvoice,
  invoiceSearchText,
  monthlyValueCents,
  nextRunFrom,
  searchWords,
  upcomingOccurrences,
  type Schedule,
} from '@billjack/domain';
import { notFound, type AppError, type Ctx } from '../../kernel/index.ts';
import { getProduct } from '../catalog/public.ts';
import { getBillingRecipient, getContact } from '../contacts/public.ts';
import { canAutoSend } from '../delivery/public.ts';
import { endedError, invalidField, staleError, statusError } from './errors.ts';
import * as repo from './repo.ts';

// ── reading ─────────────────────────────────────────────────────────────────────────────────

export function scheduleOf(row: repo.TemplateRow): Schedule {
  return {
    intervalCount: row.intervalCount,
    intervalUnit: row.intervalUnit,
    startDate: row.startDate,
    endDate: row.endDate,
    servicePeriodRule: row.servicePeriodRule,
  };
}

/** The stored content; it was validated when saved, and is read through the schema again. */
export function contentOf(row: repo.TemplateRow): RecurringContent {
  return recurringContentSchema.parse(row.content);
}

/** Whether the contact has a billing e-mail now (unknown contacts have none). */
async function hasBillingEmail(ctx: Ctx, contactId: string): Promise<boolean> {
  try {
    const recipient = await getBillingRecipient(ctx, contactId);
    return recipient.email !== null && recipient.email.trim() !== '';
  } catch {
    return false;
  }
}

export async function templateOf(ctx: Ctx, row: repo.TemplateRow): Promise<RecurringTemplate> {
  const upcoming =
    row.status === 'active' && row.nextRunDate !== null
      ? upcomingOccurrences(scheduleOf(row), row.nextRunDate, RECURRING_PREVIEW_COUNT)
      : [];
  return {
    id: row.id,
    status: row.status,
    revision: row.revision,
    contactId: row.contactId,
    content: contentOf(row),
    schedule: scheduleOf(row),
    automation: row.automation,
    mail:
      row.mailSubject !== null && row.mailBody !== null
        ? { subject: row.mailSubject, body: row.mailBody }
        : null,
    grossCents: row.grossCents,
    monthlyCents: row.monthlyCents,
    nextRunDate: row.nextRunDate,
    lastPeriodStart: row.lastPeriodStart,
    billedUntil: await repo.billedUntil(ctx, row.id),
    upcoming: upcoming.map((occurrence) => ({
      date: occurrence.date,
      servicePeriodStart: occurrence.servicePeriod?.start ?? null,
      servicePeriodEnd: occurrence.servicePeriod?.end ?? null,
    })),
    autoSendReady: await canAutoSend(ctx, row.contactId),
    billingEmailMissing: !(await hasBillingEmail(ctx, row.contactId)),
    pausedAt: row.pausedAt?.toISOString() ?? null,
    endedAt: row.endedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function requireTemplateRow(
  ctx: Ctx,
  id: string,
  lock: 'none' | 'wait' = 'none',
): Promise<repo.TemplateRow> {
  const row = await repo.findTemplate(ctx, id, lock);
  if (!row) throw notFound('Recurring template');
  return row;
}

export async function requireTemplate(ctx: Ctx, id: string): Promise<RecurringTemplate> {
  return templateOf(ctx, await requireTemplateRow(ctx, id));
}

// ── writing ─────────────────────────────────────────────────────────────────────────────────

type ParsedInput = ReturnType<typeof recurringTemplateInputSchema.parse>;

/** Contact and products must exist in this workspace; a foreign ID looks like an unknown one. */
async function assertReferences(ctx: Ctx, input: ParsedInput): Promise<void> {
  if (!(await getContact(ctx, input.contactId))) {
    throw invalidField('contactId', 'Unknown in this workspace');
  }
  const checked = new Set<string>();
  for (const [index, item] of input.content.items.entries()) {
    if (item.productId === null || checked.has(item.productId)) continue;
    if (!(await getProduct(ctx, item.productId))) {
      throw invalidField(`content.items.${String(index)}.productId`, 'Unknown in this workspace');
    }
    checked.add(item.productId);
  }
}

/** Columns that follow from the input: schedule, stage, mail, amounts and the search text. */
function inputColumns(input: ParsedInput) {
  // Templates are calculated like drafts; finalizing applies the tax regime of its day.
  const grossCents = calculateInvoice(
    input.content.items,
    input.content.totalDiscount,
    null,
  ).grossCents;
  return {
    contactId: input.contactId,
    content: input.content,
    intervalCount: input.schedule.intervalCount,
    intervalUnit: input.schedule.intervalUnit,
    startDate: input.schedule.startDate,
    endDate: input.schedule.endDate,
    servicePeriodRule: input.schedule.servicePeriodRule,
    automation: input.automation,
    mailSubject: input.mail?.subject ?? null,
    mailBody: input.mail?.body ?? null,
    grossCents,
    monthlyCents: monthlyValueCents(grossCents, input.schedule),
    searchText: invoiceSearchText({
      number: null,
      recipientName: input.content.recipient?.name ?? null,
      contactPerson: input.content.recipient?.contactPerson ?? null,
      subject: input.content.subject,
    }),
  } satisfies Partial<repo.TemplateValues>;
}

const noDateLeft = (): AppError =>
  invalidField('schedule.endDate', 'The schedule has no date from today on');

const auditEntity = (id: string) => ({ type: 'recurring_template', id });

/** `POST /recurring` – starts `active` with its first date from today on. */
export async function createTemplate(
  ctx: Ctx,
  request: RecurringTemplateInput,
): Promise<RecurringTemplate> {
  const input = recurringTemplateInputSchema.parse(request);
  await assertReferences(ctx, input);
  const nextRunDate = nextRunFrom(input.schedule, ctx.clock.today(), null);
  if (nextRunDate === null) throw noDateLeft();
  const id = await repo.insertTemplate(ctx, {
    ...inputColumns(input),
    status: 'active',
    nextRunDate,
  });
  await ctx.emit(
    recurringEvents.RecurringTemplateCreated,
    {
      templateId: id,
      contactId: input.contactId,
      automation: input.automation,
      intervalUnit: input.schedule.intervalUnit,
      intervalCount: input.schedule.intervalCount,
      nextRunDate,
    },
    { entity: auditEntity(id), summary: `Abo ${id} angelegt` },
  );
  return requireTemplate(ctx, id);
}

const sameSchedule = (row: repo.TemplateRow, schedule: Schedule): boolean => {
  const current = scheduleOf(row);
  return (
    current.intervalCount === schedule.intervalCount &&
    current.intervalUnit === schedule.intervalUnit &&
    current.startDate === schedule.startDate &&
    current.endDate === schedule.endDate &&
    current.servicePeriodRule === schedule.servicePeriodRule
  );
};

/**
 * `PUT /recurring/:id` – the whole template. Changes act on future runs only (R-ABO-07); a changed
 * schedule continues with its first date from today on, after the latest run and after the last
 * billed service period (R-ABO-05).
 */
export async function updateTemplate(
  ctx: Ctx,
  id: string,
  request: UpdateRecurringTemplateRequest,
): Promise<RecurringTemplate> {
  const input = updateRecurringTemplateRequestSchema.parse(request);
  const row = await requireTemplateRow(ctx, id, 'wait');
  if (row.status === 'ended') throw endedError();
  if (row.revision !== input.revision) throw staleError();
  await assertReferences(ctx, input);

  let nextRunDate = row.nextRunDate;
  if (!sameSchedule(row, input.schedule)) {
    // A paused template finds its next date when it is resumed.
    const today = ctx.clock.today();
    // R-ABO-05: a changed rule, start day or interval never bills a period again.
    nextRunDate =
      row.status === 'active'
        ? nextRunFrom(
            input.schedule,
            today,
            row.lastPeriodStart,
            await repo.billedUntil(ctx, row.id),
          )
        : null;
    // Without a further date an active template waits for its end date (R-ABO-08); an end date
    // in the past is "end the template", which is its own action.
    const { endDate } = input.schedule;
    if (row.status === 'active' && nextRunDate === null && (endDate === null || endDate < today)) {
      throw noDateLeft();
    }
  }
  await repo.updateTemplate(ctx, id, {
    ...inputColumns(input),
    nextRunDate,
    revision: row.revision + 1,
  });
  await ctx.emit(
    recurringEvents.RecurringTemplateUpdated,
    { templateId: id, automation: input.automation, nextRunDate },
    { entity: auditEntity(id), summary: `Abo ${id} geändert` },
  );
  return requireTemplate(ctx, id);
}

/** `POST /recurring/:id/pause` */
export async function pauseTemplate(ctx: Ctx, id: string): Promise<RecurringTemplate> {
  const row = await requireTemplateRow(ctx, id, 'wait');
  if (row.status === 'ended') throw endedError();
  if (row.status !== 'active') throw statusError();
  await repo.updateTemplate(ctx, id, { status: 'paused', pausedAt: ctx.clock.now() });
  await ctx.emit(
    recurringEvents.RecurringTemplatePaused,
    { templateId: id },
    { entity: auditEntity(id), summary: `Abo ${id} pausiert` },
  );
  return requireTemplate(ctx, id);
}

/**
 * Ends the template (R-ABO-08): by a person, or by the schedule once its end date has passed.
 * Runs and invoices stay as they are.
 */
export async function endTemplateRow(
  ctx: Ctx,
  row: repo.TemplateRow,
  reason: 'manual' | 'end_date',
): Promise<void> {
  await repo.updateTemplate(ctx, row.id, {
    status: 'ended',
    nextRunDate: null,
    pausedAt: null,
    endedAt: ctx.clock.now(),
  });
  const automatic = ctx.actor.kind === 'job' ? 'Automatik: ' : '';
  await ctx.emit(
    recurringEvents.RecurringTemplateEnded,
    { templateId: row.id, reason },
    {
      entity: auditEntity(row.id),
      summary:
        reason === 'manual'
          ? `Abo ${row.id} beendet`
          : `${automatic}Abo ${row.id} nach dem Enddatum beendet`,
    },
  );
}

/**
 * `POST /recurring/:id/resume` – continues with the first date from today on; what fell into the
 * pause is not billed afterwards. A template whose end date has passed meanwhile ends.
 */
export async function resumeTemplate(ctx: Ctx, id: string): Promise<RecurringTemplate> {
  const row = await requireTemplateRow(ctx, id, 'wait');
  if (row.status === 'ended') throw endedError();
  if (row.status !== 'paused') throw statusError();
  const today = ctx.clock.today();
  const nextRunDate = nextRunFrom(
    scheduleOf(row),
    today,
    row.lastPeriodStart,
    await repo.billedUntil(ctx, row.id),
  );
  if (nextRunDate === null) {
    if (row.endDate !== null && row.endDate >= today) {
      // Nothing left to bill, but the end date is still ahead: active until it passes.
      await repo.updateTemplate(ctx, id, { status: 'active', pausedAt: null, nextRunDate: null });
    } else {
      await endTemplateRow(ctx, row, 'end_date');
      return requireTemplate(ctx, id);
    }
  } else {
    await repo.updateTemplate(ctx, id, { status: 'active', pausedAt: null, nextRunDate });
  }
  await ctx.emit(
    recurringEvents.RecurringTemplateResumed,
    { templateId: id, nextRunDate },
    { entity: auditEntity(id), summary: `Abo ${id} fortgesetzt` },
  );
  return requireTemplate(ctx, id);
}

/** `POST /recurring/:id/end` */
export async function endTemplate(ctx: Ctx, id: string): Promise<RecurringTemplate> {
  const row = await requireTemplateRow(ctx, id, 'wait');
  if (row.status === 'ended') throw endedError();
  await endTemplateRow(ctx, row, 'manual');
  return requireTemplate(ctx, id);
}

// ── list ────────────────────────────────────────────────────────────────────────────────────

function listItemOf(
  row: repo.TemplateRow,
  counts: { dueCount: number; attentionCount: number },
): RecurringListItem {
  const content = contentOf(row);
  return {
    id: row.id,
    status: row.status,
    contactId: row.contactId,
    recipientName: content.recipient?.name ?? null,
    subject: content.subject,
    intervalCount: row.intervalCount,
    intervalUnit: row.intervalUnit,
    startDate: row.startDate,
    endDate: row.endDate,
    automation: row.automation,
    nextRunDate: row.nextRunDate,
    grossCents: row.grossCents,
    monthlyCents: row.monthlyCents,
    dueCount: counts.dueCount,
    attentionCount: counts.attentionCount,
    updatedAt: row.updatedAt.toISOString(),
  };
}

const filterOf = (query: Pick<RecurringListQuery, 'q' | 'contactId'>): repo.ListFilter => ({
  words: searchWords(query.q ?? ''),
  contactId: query.contactId,
});

const invalidCursor = (): AppError => invalidField('cursor', 'Invalid cursor');

function encodeCursor(cursor: repo.PageCursor, tab: string): string {
  return Buffer.from(JSON.stringify({ t: tab, v: cursor.value, i: cursor.id })).toString(
    'base64url',
  );
}

function decodeCursor(raw: string, tab: string): repo.PageCursor {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      't' in parsed &&
      'v' in parsed &&
      'i' in parsed &&
      parsed.t === tab &&
      typeof parsed.v === 'string' &&
      /^[01]\|\d{4}-\d{2}-\d{2}$/.test(parsed.v) &&
      typeof parsed.i === 'string' &&
      /^[0-9a-f-]{36}$/.test(parsed.i)
    ) {
      return { value: parsed.v, id: parsed.i };
    }
  } catch {
    // falls through
  }
  throw invalidCursor();
}

/** `GET /recurring` */
export async function listTemplates(ctx: Ctx, query: RecurringListQuery) {
  const cursor = query.cursor ? decodeCursor(query.cursor, query.tab) : null;
  const rows = await repo.listRows(ctx, filterOf(query), query.tab, cursor, query.limit + 1);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map((entry) => listItemOf(entry.row, entry)),
    ...(rows.length > query.limit && last
      ? { nextCursor: encodeCursor({ value: last.sortValue, id: last.row.id }, query.tab) }
      : {}),
  };
}

/** `GET /recurring/summary` */
export function templateSummary(
  ctx: Ctx,
  query: Pick<RecurringListQuery, 'q' | 'contactId'>,
): Promise<RecurringSummary> {
  return repo.summary(ctx, filterOf(query));
}
