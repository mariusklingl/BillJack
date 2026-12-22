// Dunning (INV-16, INV-18): the levels (settings), the worklist of overdue invoices, and
// the letters. Nothing is sent here – a letter is created with its PDF, and the person sends it
// through the send dialog (delivery) after a look at the mail. A fee or interest
// is only ever what the person entered (R-MAHN-01).
import {
  DEFAULT_DUNNING_LEVELS,
  dunningEvents,
  documentRecipientSchema,
  type CreateDunningNoticeRequest,
  type DocumentSnapshot,
  type DunningCandidate,
  type DunningLevel,
  type DunningNotice,
  type DunningSettings,
  type Invoice,
} from '@billjack/contracts';
import {
  buildEpcPayload,
  daysOverdue,
  dunningTotal,
  formatMoney,
  germanDate,
  resolveDunningText,
  suggestDunningLevel,
  unknownDunningPlaceholders,
  type DunningPlaceholderValues,
} from '@billjack/domain';
import { sql } from 'drizzle-orm';
import { AppError, fileResponse, files, notFound, type Ctx } from '../../kernel/index.ts';
import { getBillingRecipient } from '../contacts/public.ts';
import { getInvoice, listOpenInvoices } from '../invoices/public.ts';
import { getIssuerSnapshot, getLayoutSettings } from '../settings/public.ts';
import type { DunningDeps } from './deps.ts';
import * as repo from './repo.ts';

// ── errors ──────────────────────────────────────────────────────────────────────────────────

type NotDunnableReason = 'not_finalized' | 'not_open' | 'not_overdue' | 'correction';

const notDunnable = (reason: NotDunnableReason): AppError =>
  new AppError(409, 'DUNNING_NOT_DUNNABLE', 'The invoice cannot be dunned', { reason });
const levelUnknown = (level: number): AppError =>
  new AppError(422, 'DUNNING_LEVEL_UNKNOWN', 'The level is not configured', { level });
const deadlineInvalid = (noticeDate: string): AppError =>
  new AppError(422, 'DUNNING_DEADLINE_INVALID', 'The deadline lies before the letter', {
    noticeDate,
  });
const placeholderUnknown = (unknown: string[]): AppError =>
  new AppError(422, 'DUNNING_PLACEHOLDER_UNKNOWN', 'The text uses unknown placeholders', {
    unknown,
  });
const pdfFailed = (): AppError =>
  new AppError(502, 'DUNNING_PDF_FAILED', 'The PDF could not be created');

// ── levels ─────────────────────────────────────────────────────────────────────────────────

const levelOf = (row: repo.LevelRow): DunningLevel => ({
  level: row.level,
  name: row.name,
  daysAfterDue: row.daysAfterDue,
  subject: row.subject,
  letterText: row.letterText,
  mailBody: row.mailBody,
  feeCents: row.feeCents,
});

/** `GET /dunning/settings` – the saved levels, or the defaults; reading never writes. */
export async function getSettings(ctx: Ctx): Promise<DunningSettings> {
  const rows = await repo.loadLevels(ctx);
  if (rows.length === 0) {
    return { levels: [...DEFAULT_DUNNING_LEVELS], isDefault: true, updatedAt: null };
  }
  const updatedAt = rows.reduce(
    (latest, row) => (row.updatedAt > latest ? row.updatedAt : latest),
    rows[0]?.updatedAt ?? new Date(0),
  );
  return { levels: rows.map(levelOf), isDefault: false, updatedAt: updatedAt.toISOString() };
}

/** `PUT /dunning/settings` – replaces all levels; unknown placeholders are a validation error. */
export async function saveSettings(
  ctx: Ctx,
  levels: readonly DunningLevel[],
): Promise<DunningSettings> {
  const issues: { path: string; message: string }[] = [];
  levels.forEach((level, index) => {
    for (const field of ['subject', 'letterText', 'mailBody'] as const) {
      const unknown = unknownDunningPlaceholders(level[field]);
      if (unknown.length > 0) {
        issues.push({
          path: `levels.${String(index)}.${field}`,
          message: `Unknown placeholder: ${unknown.join(', ')}`,
        });
      }
    }
  });
  if (issues.length > 0) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Invalid input', { issues });
  }
  await repo.replaceLevels(ctx, levels);
  await ctx.emit(
    dunningEvents.DunningLevelsChanged,
    { levelCount: levels.length },
    {
      entity: { type: 'dunning_settings', id: ctx.workspaceId },
      summary: 'Mahnstufen gespeichert',
    },
  );
  return getSettings(ctx);
}

// ── worklist ───────────────────────────────────────────────────────────────────────────────

/**
 * Overdue invoices with an open amount, earliest due first, with the level to suggest. Paid and
 * cancelled invoices are never listed (`listOpenInvoices` gives only `open` and `partially_paid`).
 */
export async function listCandidates(
  ctx: Ctx,
  scope: 'due' | 'all' = 'due',
): Promise<DunningCandidate[]> {
  const today = ctx.clock.today();
  const { levels } = await getSettings(ctx);
  const open = (await listOpenInvoices(ctx, { kind: 'invoice' })).filter(
    (invoice) => invoice.number !== null && invoice.dueDate !== null && invoice.dueDate < today,
  );
  const last = await repo.lastLetters(
    ctx,
    open.map((invoice) => invoice.id),
  );
  const result: DunningCandidate[] = [];
  for (const invoice of open) {
    if (invoice.number === null || invoice.dueDate === null) continue;
    const overdue = daysOverdue(invoice.dueDate, today);
    const letter = last.get(invoice.id) ?? null;
    const deadlineRunsUntil = letter !== null && letter.deadline >= today ? letter.deadline : null;
    const suggestedLevel = suggestDunningLevel(
      levels,
      overdue,
      letter?.level ?? null,
      deadlineRunsUntil !== null,
    );
    if (scope === 'due' && suggestedLevel === null) continue;
    result.push({
      invoiceId: invoice.id,
      number: invoice.number,
      contactId: invoice.contactId,
      recipientName: invoice.recipientName,
      invoiceDate: invoice.invoiceDate,
      dueDate: invoice.dueDate,
      daysOverdue: overdue,
      openCents: invoice.openCents,
      lastLevel: letter?.level ?? null,
      lastNoticeDate: letter?.date ?? null,
      deadlineRunsUntil,
      suggestedLevel,
    });
  }
  return result;
}

// ── letters ────────────────────────────────────────────────────────────────────────────────

export async function noticeOf(ctx: Ctx, row: repo.NoticeRow): Promise<DunningNotice> {
  const pdf = await repo.fileRefOf(ctx, row.pdfFileId);
  if (!pdf) throw new Error('The PDF of a letter is missing');
  return {
    id: row.id,
    invoiceId: row.invoiceId,
    invoiceNumber: row.invoiceNumber,
    contactId: row.contactId,
    level: row.level,
    levelName: row.levelName,
    noticeDate: row.noticeDate,
    dueDate: row.dueDate,
    daysOverdue: daysOverdue(row.dueDate, row.noticeDate),
    paymentDeadline: row.paymentDeadline,
    openCents: row.openCents,
    feeCents: row.feeCents,
    interestCents: row.interestCents,
    totalCents: row.totalCents,
    subject: row.subject,
    letterText: row.letterText,
    mailBody: row.mailBody,
    pdf,
    sentAt: row.sentAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function requireNotice(ctx: Ctx, id: string): Promise<DunningNotice> {
  const row = await repo.findNotice(ctx, id);
  if (!row) throw notFound('Dunning notice');
  return noticeOf(ctx, row);
}

/** `GET /dunning/notices?invoiceId=` – newest first; an unknown invoice is 404. */
export async function listNotices(ctx: Ctx, invoiceId: string): Promise<DunningNotice[]> {
  if (!(await getInvoice(ctx, invoiceId))) throw notFound('Invoice');
  const rows = await repo.noticesOf(ctx, invoiceId);
  const result: DunningNotice[] = [];
  // One after the other: all queries of a request share the connection of its transaction.
  for (const row of rows) result.push(await noticeOf(ctx, row));
  return result;
}

function assertDunnable(
  invoice: Invoice,
  today: string,
): asserts invoice is Invoice & {
  number: string;
  dueDate: string;
} {
  if (invoice.kind === 'correction') throw notDunnable('correction');
  if (invoice.finalizedAt === null || invoice.number === null) throw notDunnable('not_finalized');
  if (invoice.status !== 'open' && invoice.status !== 'partially_paid')
    throw notDunnable('not_open');
  if (invoice.openCents <= 0) throw notDunnable('not_open');
  if (invoice.dueDate === null || invoice.dueDate >= today) throw notDunnable('not_overdue');
}

/**
 * `POST /dunning/notices` – one transaction: serialize per invoice → check → sender of today →
 * texts → PDF → store → write → event. Asked twice for the same level on the same day, it answers
 * with the letter already written.
 */
export async function createNotice(
  ctx: Ctx,
  deps: DunningDeps,
  input: CreateDunningNoticeRequest,
): Promise<{ notice: DunningNotice; created: boolean }> {
  const today = ctx.clock.today();
  // Two clicks at once write one letter: the second waits here and then finds the first.
  await ctx.db.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`billjack.dunning:${input.invoiceId}`}, 0))`,
  );
  const invoice = await getInvoice(ctx, input.invoiceId);
  if (!invoice) throw notFound('Invoice');
  assertDunnable(invoice, today);

  const existing = (await repo.noticesOf(ctx, invoice.id)).find(
    (row) => row.level === input.level && row.noticeDate === today,
  );
  if (existing) return { notice: await noticeOf(ctx, existing), created: false };

  const { levels } = await getSettings(ctx);
  const level = levels.find((entry) => entry.level === input.level);
  if (!level) throw levelUnknown(input.level);
  if (input.paymentDeadline < today) throw deadlineInvalid(today);
  const unknown = unknownDunningPlaceholders(input.letterText);
  if (unknown.length > 0) throw placeholderUnknown(unknown);

  const { taxStatus: _taxStatus, ...issuer } = await getIssuerSnapshot(ctx, today);
  const greeting = invoice.contactId
    ? (await getBillingRecipient(ctx, invoice.contactId)).greeting
    : null;
  const recipient = documentRecipientSchema.parse(
    invoice.recipient ?? {
      name: '',
      contactPerson: null,
      addressLines: [],
      country: null,
      vatId: null,
      number: null,
    },
  );
  const amounts = {
    openCents: invoice.openCents,
    feeCents: input.feeCents,
    interestCents: input.interestCents,
  };
  const totalCents = dunningTotal(amounts);
  const overdue = daysOverdue(invoice.dueDate, today);
  const values: DunningPlaceholderValues = {
    'company.name': issuer.name,
    'company.owner': issuer.owner,
    'contact.greeting': greeting,
    'contact.name': recipient.name,
    'contact.person': recipient.contactPerson,
    'contact.number': recipient.number,
    'document.number': invoice.number,
    'document.date': invoice.invoiceDate === null ? null : germanDate(invoice.invoiceDate),
    'document.total': formatMoney(invoice.grossCents),
    'invoice.due_date': germanDate(invoice.dueDate),
    'dunning.level_name': level.name,
    'dunning.days_overdue': String(overdue),
    'dunning.open_amount': formatMoney(amounts.openCents),
    'dunning.fee': formatMoney(amounts.feeCents),
    'dunning.interest': formatMoney(amounts.interestCents),
    'dunning.total': formatMoney(totalCents),
    'dunning.payment_deadline': germanDate(input.paymentDeadline),
  };
  const letterText = resolveDunningText(input.letterText, values);
  const subject = resolveDunningText(level.subject, values)
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 200);
  const mailBody = resolveDunningText(level.mailBody, values);

  const document: DocumentSnapshot = {
    kind: 'invoice',
    number: invoice.number,
    correction: null,
    issuer,
    recipient,
    invoiceDate: today,
    service: null,
    dueDate: null,
    paymentTermDays: null,
    reference: invoice.reference,
    subject: '',
    headerText: '',
    footerText: '',
    items: [],
    subtotalCents: 0,
    totalDiscount: null,
    totalDiscountCents: 0,
    netCents: 0,
    taxCents: 0,
    grossCents: 0,
    currency: 'EUR',
    taxMode: invoice.taxMode,
    placeOfSupply: invoice.placeOfSupply,
    notices: [],
  };
  // R-PAY-01 for letters: the code asks for the total of the letter, with the invoice number as
  // the reference – only when the invoice itself carried a code.
  const bank = issuer.bank;
  const payload =
    invoice.paymentCode && bank
      ? buildEpcPayload({
          name: bank.holder.trim() === '' ? issuer.name : bank.holder,
          iban: bank.iban,
          bic: bank.bic,
          amountCents: totalCents,
          remittance: invoice.number,
        })
      : null;
  const {
    updatedAt: _updatedAt,
    paymentCode: _paymentCodeDefault,
    ...layout
  } = await getLayoutSettings(ctx);
  const logo = await logoOf(ctx, issuer.logoFileId);
  let bytes: Uint8Array;
  try {
    bytes = await deps.renderPdf(
      {
        document,
        title: level.name,
        invoiceDate: invoice.invoiceDate,
        dueDate: invoice.dueDate,
        paymentDeadline: input.paymentDeadline,
        letterText,
        ...amounts,
        totalCents,
      },
      layout,
      payload === null ? { logo } : { logo, paymentCode: { payload } },
    );
  } catch {
    // The renderer's message may quote the letter; it is neither logged nor returned.
    throw pdfFailed();
  }
  const pdf = await files.store(ctx, {
    bytes,
    originalName: `${level.name} ${invoice.number}.pdf`,
    allowedMimeTypes: ['application/pdf'],
  });
  const id = await repo.insertNotice(ctx, {
    invoiceId: invoice.id,
    contactId: invoice.contactId,
    level: level.level,
    levelName: level.name,
    noticeDate: today,
    invoiceNumber: invoice.number,
    dueDate: invoice.dueDate,
    paymentDeadline: input.paymentDeadline,
    ...amounts,
    totalCents,
    subject,
    letterText,
    mailBody,
    issuer,
    recipient,
    pdfFileId: pdf.id,
    pdfSha256: pdf.sha256,
  });
  await ctx.emit(
    dunningEvents.DunningNoticeCreated,
    {
      noticeId: id,
      invoiceId: invoice.id,
      level: level.level,
      ...amounts,
      totalCents,
      pdfFileId: pdf.id,
    },
    {
      entity: { type: 'invoice', id: invoice.id },
      summary: `${level.name} zur Rechnung ${invoice.number} erstellt`,
    },
  );
  return { notice: await requireNotice(ctx, id), created: true };
}

async function logoOf(
  ctx: Ctx,
  fileId: string | null,
): Promise<{ bytes: Uint8Array; mime: 'image/png' | 'image/jpeg' } | null> {
  if (fileId === null) return null;
  const { ref, bytes } = await files.read(ctx, fileId);
  return ref.mime === 'image/png' || ref.mime === 'image/jpeg' ? { bytes, mime: ref.mime } : null;
}

/** `GET /dunning/notices/:id/pdf` – always the stored file. */
export async function noticePdfResponse(
  ctx: Ctx,
  id: string,
  download: boolean,
): Promise<Response> {
  const row = await repo.findNotice(ctx, id);
  if (!row) throw notFound('Dunning notice');
  return fileResponse(await files.read(ctx, row.pdfFileId), download ? 'attachment' : 'inline');
}
