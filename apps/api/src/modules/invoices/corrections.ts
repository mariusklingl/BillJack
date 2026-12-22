// Corrections of invoices (R-KOR-01 … R-KOR-07). A correction is a row of this
// module's table (`kind = 'correction'`), so the module that owns the table writes it; the routes
// live in the `credit-notes` module, which calls these functions through `public.ts`.
//
// Amounts come from `packages/domain/src/correction`. Everything that changes amounts or numbers
// holds the row of the corrected invoice `FOR UPDATE` until the transaction ends: two corrections
// of the same invoice run one after the other, and the second sees what the first credited
// (R-KOR-04). Migration 0017_corrections_guards is the net below.
import {
  correctionEvents,
  documentRecipientSchema,
  invoiceEvents,
  type CorrectionCheck,
  type CorrectionDraftContent,
  type CorrectionKind,
  type CorrectionListItem,
  type CorrectionListQuery,
  type CorrectionSource,
  type DocumentRecipient,
  type DocumentSnapshot,
  type Invoice,
} from '@billjack/contracts';
import {
  buildCorrectionSnapshot,
  cancellationOf,
  checkCorrection,
  correctionEffect,
  correctionStatus,
  fullSelection,
  germanDate,
  invoiceSearchText,
  isCorrectable,
  multiplyByQuantity,
  partialCorrectionOf,
  retainUntil,
  searchWords,
  type CorrectionBase,
  type CorrectionCalculation,
  type CorrectionItemText,
} from '@billjack/domain';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  AppError,
  conflict,
  fileResponse,
  files,
  notFound,
  numbering,
  type Ctx,
} from '../../kernel/index.ts';
import { getBillingRecipient } from '../contacts/public.ts';
import { checkCompanyComplete, getIssuerSnapshot, getTextTemplate } from '../settings/public.ts';
import type { InvoicesDeps } from './deps.ts';
import { pdfName, renderDocument } from './pdf.ts';
import * as repo from './repo.ts';
import {
  finalizedError,
  notFinalizedError,
  numberPreview,
  previewIssuer,
  requireInvoice,
  requireRow,
  staleError,
} from './service.ts';

const KIND_TITLE: Record<CorrectionKind, string> = {
  cancellation: 'Stornorechnung',
  partial: 'Rechnungskorrektur',
};

// ── errors ──────────────────────────────────────────────────────────────────────────────────

const correctionOfCorrection = (): AppError =>
  conflict('CORRECTION_OF_CORRECTION', 'A correction cannot be corrected');
const alreadyCancelled = (): AppError =>
  conflict('INVOICE_ALREADY_CANCELLED', 'The invoice is cancelled already');
const alreadyCorrected = (): AppError =>
  conflict('INVOICE_ALREADY_CORRECTED', 'The invoice was corrected already; correct the rest');
const legacyCancelOnly = (): AppError =>
  conflict(
    'CORRECTION_LEGACY_CANCEL_ONLY',
    'A taken-over invoice can only be cancelled as a whole',
  );
const refundExceeded = (): AppError =>
  conflict('CORRECTION_REFUND_EXCEEDED', 'The refund would leave the range of the correction');
const totalExceeded = (correctableCents: number, creditedCents: number): AppError =>
  new AppError(409, 'CORRECTION_TOTAL_EXCEEDED', 'More than the invoice total would be credited', {
    correctableCents,
    creditedCents,
  });
const incomplete = (findings: CorrectionCheck['findings']): AppError =>
  new AppError(422, 'CORRECTION_INCOMPLETE', 'The correction is not complete', { findings });
const invalidItem = (index: number): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
    issues: [
      { path: `content.items.${String(index)}.position`, message: 'Unknown or repeated item' },
    ],
  });

// ── the invoice and what was credited of it ─────────────────────────────────────────────────

interface Origin {
  readonly row: repo.InvoiceRow & { number: string; invoiceDate: string };
  readonly items: repo.InvoiceItemRow[];
  readonly base: CorrectionBase;
  /** What the correction sheet prints of each item. */
  readonly texts: CorrectionItemText[];
  /** A taken-over invoice: only its total is known. */
  readonly legacy: boolean;
  /** Whom the correction is addressed to (R-KOR-01 → R-RE-02). */
  readonly recipient: DocumentRecipient | null;
  /**
   * The contact of the correction: the one of the invoice. A taken-over invoice may have none –
   * then it is the contact its cancellation names (`addressee`).
   */
  readonly contactId: string | null;
}

/** A correction can only name a finalized invoice (R-KOR-01). */
function requireCorrectable(
  row: repo.InvoiceRow,
): asserts row is repo.InvoiceRow & { number: string; invoiceDate: string } {
  if (row.kind === 'correction') throw correctionOfCorrection();
  if (row.finalizedAt === null || row.number === null || row.invoiceDate === null) {
    throw notFinalizedError();
  }
}

const amountOf = (item: repo.InvoiceItemRow): number =>
  multiplyByQuantity(item.unitPriceCents, repo.milliOf(item.quantity));

/**
 * The invoice with what its finalized corrections credited – per item (by position) and in
 * total. Call it under the lock of the invoice when amounts are written.
 */
async function originOf(
  ctx: Ctx,
  row: repo.InvoiceRow,
  addressee: string | null = null,
): Promise<Origin> {
  requireCorrectable(row);
  if (row.legacy) return legacyOriginOf(ctx, row, addressee);
  const items = await repo.loadItems(ctx, row.id);
  const credited = new Map<number, { amount: number; discount: number }>();
  let creditedSubtotal = 0;
  let creditedTotalDiscount = 0;
  let creditedCents = 0;
  for (const correction of await repo.correctionsOf(ctx, row.id, { finalizedOnly: true })) {
    let subtotal = 0;
    for (const item of await repo.loadItems(ctx, correction.id)) {
      const amount = amountOf(item);
      const sum = credited.get(item.position) ?? { amount: 0, discount: 0 };
      credited.set(item.position, {
        amount: sum.amount - amount,
        discount: sum.discount - (amount - item.netCents),
      });
      subtotal += item.netCents;
    }
    creditedSubtotal -= subtotal;
    creditedTotalDiscount -= subtotal - correction.netCents;
    creditedCents -= correction.grossCents;
  }
  const subtotalCents = items.reduce((sum, item) => sum + item.netCents, 0);
  return {
    row,
    items,
    legacy: false,
    recipient: parseRecipient(row.recipient),
    contactId: row.contactId,
    texts: items.map((item) => ({
      position: item.position,
      name: item.name,
      description: item.description,
      unit: item.unit,
    })),
    base: {
      items: items.map((item) => ({
        position: item.position,
        quantityMilli: repo.milliOf(item.quantity),
        unitPriceCents: item.unitPriceCents,
        discount: repo.discountOf(item.discountType, item.discountValue),
        amountCents: amountOf(item),
        netCents: item.netCents,
        creditedAmountCents: credited.get(item.position)?.amount ?? 0,
        creditedDiscountCents: credited.get(item.position)?.discount ?? 0,
      })),
      subtotalCents,
      totalDiscount: repo.discountOf(row.totalDiscountType, row.totalDiscountValue),
      totalDiscountCents: subtotalCents - row.netCents,
      grossCents: row.grossCents,
      creditedSubtotalCents: creditedSubtotal,
      creditedTotalDiscountCents: creditedTotalDiscount,
      creditedCents,
    },
  };
}

/** The position of the one collective item of a taken-over invoice. */
const LEGACY_POSITION = 1;

/**
 * R-KOR-01, R-KOR-03 for a taken-over invoice: it has no items, only its
 * gross amount. Its cancellation reverses that amount as one collective item "Storno Rechnung
 * <Nr.> vom <Datum>" – a counter-item, never a discount. Its recipient has no address of its
 * own: the address comes from the contact at the time of the cancellation (missing: the check
 * blocks with `recipient_address_missing`). An invoice taken over without a contact is
 * cancelled towards the contact the request names (`addressee`); the invoice itself stays as it
 * is.
 */
async function legacyOriginOf(
  ctx: Ctx,
  row: repo.InvoiceRow & { number: string; invoiceDate: string },
  addressee: string | null,
): Promise<Origin> {
  let creditedCents = 0;
  for (const correction of await repo.correctionsOf(ctx, row.id, { finalizedOnly: true })) {
    creditedCents -= correction.grossCents;
  }
  const stored = parseRecipient(row.recipient);
  let recipient = stored;
  const contactId = row.contactId ?? addressee;
  if (contactId !== null) {
    const contact = await getBillingRecipient(ctx, contactId);
    recipient = {
      name: contact.name,
      contactPerson: contact.contactPerson,
      addressLines: contact.addressLines,
      country: contact.country,
      vatId: contact.vatId,
      number: contact.number ?? stored?.number ?? null,
    };
  }
  return {
    row,
    items: [],
    legacy: true,
    recipient,
    contactId,
    texts: [
      {
        position: LEGACY_POSITION,
        name: `Storno Rechnung ${row.number} vom ${germanDate(row.invoiceDate)}`,
        description: null,
        unit: null,
      },
    ],
    base: {
      items: [
        {
          position: LEGACY_POSITION,
          quantityMilli: 1000,
          unitPriceCents: row.grossCents,
          discount: null,
          amountCents: row.grossCents,
          netCents: row.grossCents,
          creditedAmountCents: creditedCents,
          creditedDiscountCents: 0,
        },
      ],
      subtotalCents: row.grossCents,
      totalDiscount: null,
      totalDiscountCents: 0,
      grossCents: row.grossCents,
      creditedSubtotalCents: creditedCents,
      creditedTotalDiscountCents: 0,
      creditedCents,
    },
  };
}

/** R-KOR-07, R-KOR-03: why a cancellation is not possible; `null` when it is. */
function cancelBlockerOf(origin: Origin): CorrectionSource['cancelBlocker'] {
  if (origin.row.status === 'cancelled') return 'invoice_cancelled';
  if (origin.base.creditedCents > 0) return 'invoice_corrected';
  return null;
}

/** `GET /corrections/source?invoiceId=` – reads only. */
export async function correctionSource(ctx: Ctx, invoiceId: string): Promise<CorrectionSource> {
  const origin = await originOf(ctx, await requireRow(ctx, invoiceId));
  const { row, base, items, texts } = origin;
  const recipient = origin.recipient;
  return {
    invoiceId: row.id,
    number: row.number,
    invoiceDate: row.invoiceDate,
    status: row.status,
    recipientName: recipient?.name ?? '',
    grossCents: row.grossCents,
    openCents: row.openCents,
    subtotalCents: base.subtotalCents,
    totalDiscount: base.totalDiscount,
    totalDiscountCents: base.totalDiscountCents,
    items: base.items.map((item, index) => ({
      position: item.position,
      name: items[index]?.name ?? texts[index]?.name ?? '',
      description: items[index]?.description ?? texts[index]?.description ?? null,
      quantityMilli: item.quantityMilli,
      unit: items[index]?.unit ?? texts[index]?.unit ?? null,
      unitPriceCents: item.unitPriceCents,
      discount: item.discount,
      amountCents: item.amountCents,
      netCents: item.netCents,
      creditedAmountCents: item.creditedAmountCents,
      creditedDiscountCents: item.creditedDiscountCents,
      // A taken-over invoice is cancelled as a whole only.
      correctable: !origin.legacy && isCorrectable(item),
    })),
    creditedSubtotalCents: base.creditedSubtotalCents,
    creditedTotalDiscountCents: base.creditedTotalDiscountCents,
    creditedCents: base.creditedCents,
    correctableCents: row.grossCents - base.creditedCents,
    cancelBlocker: cancelBlockerOf(origin),
    numberPreview: await numberPreview(ctx, 'correction'),
  };
}

// ── drafts ──────────────────────────────────────────────────────────────────────────────────

/** The content of a stored correction draft; quantities read back as credited (positive). */
function contentOf(
  row: repo.InvoiceRow,
  items: readonly repo.InvoiceItemRow[],
): CorrectionDraftContent {
  return {
    reason: row.correctionReason,
    invoiceDate: row.invoiceDate,
    subject: row.subject,
    headerText: row.headerText,
    footerText: row.footerText,
    items: items.map((item) => ({
      position: item.position,
      quantityMilli: -repo.milliOf(item.quantity),
      unitPriceCents: item.unitPriceCents,
    })),
  };
}

/** Columns of a correction that follow from its content and amounts. */
function amountColumns(
  content: CorrectionDraftContent,
  calculation: CorrectionCalculation,
  recipient: DocumentRecipient | null,
  number: string | null,
) {
  const total = repo.discountColumns(calculation.totalDiscount);
  return {
    correctionReason: content.reason,
    invoiceDate: content.invoiceDate,
    subject: content.subject,
    headerText: content.headerText,
    footerText: content.footerText,
    totalDiscountType: total.type,
    totalDiscountValue: total.value,
    netCents: calculation.netCents,
    taxCents: calculation.taxCents,
    grossCents: calculation.grossCents,
    searchText: invoiceSearchText({
      number,
      recipientName: recipient?.name ?? null,
      contactPerson: recipient?.contactPerson ?? null,
      subject: content.subject,
    }),
  } satisfies Partial<repo.InvoiceValues>;
}

/** The items of a correction: amounts of the calculation, texts of the invoice item. */
function itemColumns(origin: Origin, calculation: CorrectionCalculation): repo.ItemValues[] {
  const byPosition = new Map(origin.items.map((item) => [item.position, item]));
  const textOf = new Map(origin.texts.map((text) => [text.position, text]));
  return calculation.items.map((line) => {
    const source = byPosition.get(line.position);
    const text = textOf.get(line.position);
    const discount = repo.discountColumns(line.discount);
    return {
      position: line.position,
      productId: source?.productId ?? null,
      name: source?.name ?? text?.name ?? '',
      description: source?.description ?? text?.description ?? null,
      quantity: repo.quantityOf(line.quantityMilli),
      unit: source?.unit ?? text?.unit ?? null,
      unitCode: source?.unitCode ?? null,
      unitPriceCents: line.unitPriceCents,
      discountType: discount.type,
      discountValue: discount.value,
      taxCode: line.taxCode,
      taxRateBp: line.taxRateBp,
      netCents: line.netCents,
      taxCents: line.taxCents,
      grossCents: line.grossCents,
    };
  });
}

const parseRecipient = (value: unknown): DocumentRecipient | null =>
  documentRecipientSchema.nullable().parse(value ?? null);

/** A new correction row (a draft) with its items; event `invoice.draft_created`. */
async function insertCorrection(
  ctx: Ctx,
  origin: Origin,
  kind: CorrectionKind,
  content: CorrectionDraftContent,
  calculation: CorrectionCalculation,
): Promise<string> {
  const { row, recipient } = origin;
  const id = await repo.insertInvoice(ctx, {
    kind: 'correction',
    correctsInvoiceId: row.id,
    correctionKind: kind,
    contactId: origin.contactId,
    recipient,
    placeOfSupply: row.placeOfSupply,
    taxableDomestic: row.taxableDomestic,
    serviceDate: row.serviceDate,
    servicePeriodStart: row.servicePeriodStart,
    servicePeriodEnd: row.servicePeriodEnd,
    paymentTermDays: null,
    dueDate: null,
    reference: row.reference,
    ...amountColumns(content, calculation, recipient, null),
  });
  await repo.replaceItems(ctx, id, itemColumns(origin, calculation));
  await ctx.emit(
    invoiceEvents.InvoiceDraftCreated,
    { invoiceId: id, kind: 'correction', contactId: origin.contactId, source: 'correction' },
    {
      entity: { type: 'invoice', id },
      summary: `Entwurf einer ${KIND_TITLE[kind]} zu Rechnung ${row.number} angelegt`,
    },
  );
  return id;
}

/** Subject and texts a new correction starts with (COR-03). */
async function defaultTexts(ctx: Ctx, origin: Origin, kind: CorrectionKind) {
  const header = await getTextTemplate(ctx, 'correction_header');
  const footer = await getTextTemplate(ctx, 'correction_footer');
  const prefix = kind === 'cancellation' ? 'Storno' : 'Korrektur';
  const subject = origin.row.subject
    ? `${prefix} zu ${origin.row.subject}`.slice(0, 200)
    : KIND_TITLE[kind];
  return { subject, headerText: header?.body ?? null, footerText: footer?.body ?? null };
}

/**
 * `POST /corrections` – a partial correction draft of a finalized invoice: today's date, the
 * default texts and every correctable item no correction touched yet (SCR-25). Refused for a
 * correction, a draft and a cancelled invoice.
 */
export async function createCorrectionDraft(ctx: Ctx, invoiceId: string): Promise<Invoice> {
  const origin = await originOf(ctx, await requireRow(ctx, invoiceId));
  if (origin.row.status === 'cancelled') throw alreadyCancelled();
  if (origin.legacy) throw legacyCancelOnly();
  const full = partialCorrectionOf(origin.base, fullSelection(origin.base));
  // With a deduction line the whole selection may pass the total: start with nothing selected.
  const items = full.ok ? fullSelection(origin.base) : [];
  const content: CorrectionDraftContent = {
    reason: null,
    invoiceDate: ctx.clock.today(),
    ...(await defaultTexts(ctx, origin, 'partial')),
    items,
  };
  const calculation = partialCorrectionOf(origin.base, items).calculation;
  if (!calculation) throw new Error('A full selection names every item once');
  const id = await insertCorrection(ctx, origin, 'partial', content, calculation);
  return requireInvoice(ctx, id);
}

/** A correction row of this workspace; anything else looks unknown. */
async function requireCorrection(
  ctx: Ctx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<repo.InvoiceRow & { correctsInvoiceId: string; correctionKind: CorrectionKind }> {
  const row = await requireRow(ctx, id, options);
  if (row.kind !== 'correction' || !row.correctsInvoiceId || !row.correctionKind) {
    throw notFound('Correction');
  }
  return { ...row, correctsInvoiceId: row.correctsInvoiceId, correctionKind: row.correctionKind };
}

/** Selections in the order of the invoice; a position unknown or repeated is invalid input. */
function calculateDraft(origin: Origin, content: CorrectionDraftContent) {
  const sorted = [...content.items].sort((a, b) => a.position - b.position);
  const result = partialCorrectionOf(origin.base, sorted);
  if (!result.calculation) {
    const [problem] = result.problems;
    const index = Number(/^items\.(\d+)\./.exec(problem?.path ?? '')?.[1] ?? 0);
    const position = sorted[index]?.position;
    throw invalidItem(
      Math.max(
        0,
        content.items.findIndex((item) => item.position === position),
      ),
    );
  }
  return { content: { ...content, items: sorted }, calculation: result.calculation };
}

/**
 * `PUT /corrections/:id` – the whole content of a partial correction draft. A selection that
 * passes a limit is kept (the check reports it); one naming no item of the invoice is refused.
 */
export async function updateCorrectionDraft(
  ctx: Ctx,
  id: string,
  revision: number,
  input: CorrectionDraftContent,
): Promise<Invoice> {
  const row = await requireCorrection(ctx, id, { lock: true });
  if (row.finalizedAt !== null) throw finalizedError();
  if (row.revision !== revision) throw staleError();
  const origin = await originOf(ctx, await requireRow(ctx, row.correctsInvoiceId), row.contactId);
  const { content, calculation } = calculateDraft(origin, input);
  await repo.updateInvoice(ctx, id, {
    ...amountColumns(content, calculation, parseRecipient(row.recipient), null),
    revision: row.revision + 1,
  });
  await repo.replaceItems(ctx, id, itemColumns(origin, calculation));
  return requireInvoice(ctx, id);
}

/** `DELETE /corrections/:id` – drafts only. */
export async function discardCorrectionDraft(ctx: Ctx, id: string): Promise<void> {
  const row = await requireCorrection(ctx, id, { lock: true });
  if (row.finalizedAt !== null) throw finalizedError();
  await repo.deleteDraft(ctx, id);
  await ctx.emit(
    invoiceEvents.InvoiceDraftDiscarded,
    { invoiceId: id, kind: 'correction' },
    {
      entity: { type: 'invoice', id },
      summary: `Entwurf einer ${KIND_TITLE[row.correctionKind]} verworfen`,
    },
  );
}

// ── check ───────────────────────────────────────────────────────────────────────────────────

interface Checked {
  readonly findings: CorrectionCheck['findings'];
  /** `null` while a finding concerns the selection. */
  readonly calculation: CorrectionCalculation | null;
  /** What the selection would credit as entered, also past a limit (for error details). */
  readonly lenientCreditedCents: number;
  readonly effect: CorrectionCheck['effect'];
}

async function runCheck(
  ctx: Ctx,
  origin: Origin,
  content: CorrectionDraftContent,
  cancellation?: CorrectionCalculation,
): Promise<Checked> {
  const { missing } = await checkCompanyComplete(ctx);
  const result = checkCorrection({
    content,
    base: origin.base,
    invoiceDate: origin.row.invoiceDate,
    companyMissing: missing,
    taxMode: origin.row.taxMode,
    recipientAddressLines: origin.recipient?.addressLines ?? null,
    ...(cancellation ? { calculation: cancellation } : {}),
  });
  const calculation = result.calculation;
  const effect =
    calculation &&
    calculation.creditedCents > 0 &&
    calculation.creditedCents <= origin.row.grossCents - origin.base.creditedCents
      ? correctionEffect({
          invoiceGrossCents: origin.row.grossCents,
          invoiceOpenCents: origin.row.openCents,
          creditedBeforeCents: origin.base.creditedCents,
          creditedCents: calculation.creditedCents,
        })
      : null;
  const lenient = cancellation ?? partialCorrectionOf(origin.base, content.items).calculation;
  return {
    findings: result.findings,
    calculation,
    lenientCreditedCents: lenient?.creditedCents ?? 0,
    effect,
  };
}

/** `GET /corrections/:id/check` – a draft only; reads, never writes. */
export async function checkCorrectionDraft(ctx: Ctx, id: string): Promise<CorrectionCheck> {
  const row = await requireCorrection(ctx, id);
  if (row.finalizedAt !== null) throw finalizedError();
  const origin = await originOf(ctx, await requireRow(ctx, row.correctsInvoiceId), row.contactId);
  const checked = await runCheck(ctx, origin, contentOf(row, await repo.loadItems(ctx, id)));
  return {
    ready: checked.findings.length === 0,
    findings: checked.findings,
    numberPreview: await numberPreview(ctx, 'correction'),
    effect: checked.effect,
  };
}

// ── finalize ────────────────────────────────────────────────────────────────────────────────

/** The sheet of a correction: the recipient and service of the invoice, the regime of the invoice. */
async function documentOf(
  ctx: Ctx,
  origin: Origin,
  correction: repo.InvoiceRow & { correctionKind: CorrectionKind },
  content: CorrectionDraftContent,
  calculation: CorrectionCalculation,
  number: string | null,
  issuer: DocumentSnapshot['issuer'],
): Promise<DocumentSnapshot> {
  const { row } = origin;
  const greeting = origin.contactId
    ? (await getBillingRecipient(ctx, origin.contactId)).greeting
    : null;
  return buildCorrectionSnapshot({
    number,
    correction: {
      kind: correction.correctionKind,
      invoiceNumber: row.number,
      invoiceDate: row.invoiceDate,
      reason: content.reason,
    },
    recipient: origin.recipient ?? {
      name: '',
      contactPerson: null,
      addressLines: [],
      country: null,
      vatId: null,
      number: null,
    },
    placeOfSupply: row.placeOfSupply,
    serviceDate: row.serviceDate,
    servicePeriodStart: row.servicePeriodStart,
    servicePeriodEnd: row.servicePeriodEnd,
    reference: row.reference,
    invoiceDate: content.invoiceDate,
    subject: content.subject,
    headerText: content.headerText,
    footerText: content.footerText,
    calculation,
    itemTexts: origin.texts,
    issuer,
    taxMode: row.taxMode,
    greeting,
  });
}

/** R-KU-03: the day whose sender counts – the service date of the invoice, at a period its end. */
const taxDateOf = (row: repo.InvoiceRow & { invoiceDate: string }): string =>
  row.serviceDate ?? row.servicePeriodEnd ?? row.servicePeriodStart ?? row.invoiceDate;

/**
 * Finalizes a correction draft and sets its effect – under the lock of the invoice: number,
 * sheet, PDF, the correction's own open amount (refund due) and the invoice's open amount and
 * status (R-KOR-02, R-KOR-05). Anything thrown rolls all of it back, the number included.
 */
async function finalizeRow(
  ctx: Ctx,
  deps: InvoicesDeps,
  origin: Origin,
  correction: repo.InvoiceRow & { correctionKind: CorrectionKind },
  content: CorrectionDraftContent,
  calculation: CorrectionCalculation,
): Promise<Invoice> {
  const { row } = origin;
  const effect = correctionEffect({
    invoiceGrossCents: row.grossCents,
    invoiceOpenCents: row.openCents,
    creditedBeforeCents: origin.base.creditedCents,
    creditedCents: calculation.creditedCents,
  });
  const { taxStatus, ...issuer } = await getIssuerSnapshot(ctx, taxDateOf(row));
  // A number in use already (a start value set lower, R-NUM-05) is stepped over, as for invoices.
  const { formatted: number } = await numbering.next(ctx, 'correction', {
    isTaken: (candidate) => repo.numberInUse(ctx, 'correction', candidate),
    // R-NUM-03: the date variables are those of the correction's date.
    ...(content.invoiceDate === null ? {} : { date: content.invoiceDate }),
  });
  const document = await documentOf(ctx, origin, correction, content, calculation, number, issuer);
  const bytes = await renderDocument(ctx, deps, document);
  const pdf = await files.store(ctx, {
    bytes,
    originalName: pdfName(number, KIND_TITLE[correction.correctionKind]),
    allowedMimeTypes: ['application/pdf'],
  });

  // Items first: once `finalized_at` is set, the trigger locks them (R-KOR-02).
  await repo.replaceItems(ctx, correction.id, itemColumns(origin, calculation));
  await repo.updateInvoice(ctx, correction.id, {
    ...amountColumns(content, calculation, origin.recipient, number),
    status: correctionStatus({
      creditedCents: calculation.creditedCents,
      refundDueCents: effect.refundDueCents,
    }),
    number,
    finalizedAt: ctx.clock.now(),
    issuer: { ...issuer, taxStatus },
    recipient: document.recipient,
    taxMode: row.taxMode,
    headerTextResolved: document.headerText,
    footerTextResolved: document.footerText,
    openCents: -effect.refundDueCents,
    pdfFileId: pdf.id,
    pdfSha256: pdf.sha256,
    retainUntil: retainUntil(ctx.clock.today()),
  });
  // Then the invoice: the guard measures its open amount against the corrections (R-KOR-05).
  await repo.setOpenAmount(ctx, row.id, effect.invoiceOpenAfterCents, effect.invoiceStatusAfter);

  const title = KIND_TITLE[correction.correctionKind];
  const invoiceEntity = { type: 'invoice', id: row.id };
  await ctx.emit(
    invoiceEvents.InvoiceFinalized,
    {
      invoiceId: correction.id,
      kind: 'correction',
      number,
      contactId: origin.contactId,
      invoiceDate: content.invoiceDate ?? ctx.clock.today(),
      dueDate: null,
      grossCents: calculation.grossCents,
      taxableDomestic: row.taxableDomestic,
      pdfFileId: pdf.id,
    },
    {
      entity: { type: 'invoice', id: correction.id },
      summary: `${title} ${number} zu Rechnung ${row.number} festgeschrieben`,
    },
  );
  if (effect.invoiceOpenAfterCents !== row.openCents || effect.invoiceStatusAfter !== row.status) {
    await ctx.emit(
      invoiceEvents.InvoiceOpenAmountChanged,
      {
        invoiceId: row.id,
        openCents: effect.invoiceOpenAfterCents,
        status: effect.invoiceStatusAfter,
      },
      {
        entity: invoiceEntity,
        summary: `Offener Betrag der Rechnung ${row.number} durch ${title} ${number} geändert`,
        diff: {
          openCents: { from: row.openCents, to: effect.invoiceOpenAfterCents },
          status: { from: row.status, to: effect.invoiceStatusAfter },
        },
      },
    );
  }
  if (effect.invoiceStatusAfter === 'paid' && row.status !== 'paid') {
    await ctx.emit(
      invoiceEvents.InvoicePaid,
      { invoiceId: row.id, number: row.number, grossCents: row.grossCents },
      { entity: invoiceEntity, summary: `Rechnung ${row.number} beglichen` },
    );
  }
  if (effect.invoiceStatusAfter === 'cancelled') {
    await ctx.emit(
      invoiceEvents.InvoiceCancelled,
      { invoiceId: row.id, number: row.number, correctionId: correction.id },
      { entity: invoiceEntity, summary: `Rechnung ${row.number} storniert durch ${number}` },
    );
  }
  await ctx.emit(
    correctionEvents.CorrectionFinalized,
    {
      correctionId: correction.id,
      invoiceId: row.id,
      correctionKind: correction.correctionKind,
      invoiceDate: content.invoiceDate ?? ctx.clock.today(),
      creditedCents: calculation.creditedCents,
      invoiceOpenCents: effect.invoiceOpenAfterCents,
      invoiceStatus: effect.invoiceStatusAfter,
      refundDueCents: effect.refundDueCents,
    },
    {
      entity: { type: 'invoice', id: correction.id },
      summary: `Wirkung der ${title} ${number} gesetzt`,
    },
  );
  return requireInvoice(ctx, correction.id);
}

/** Refuses with the error the findings stand for; returns the calculation when there are none. */
function acceptedCalculation(origin: Origin, checked: Checked): CorrectionCalculation {
  if (checked.findings.some((finding) => finding.code === 'total_exceeded')) {
    throw totalExceeded(
      origin.row.grossCents - origin.base.creditedCents,
      checked.lenientCreditedCents,
    );
  }
  if (checked.findings.length > 0 || !checked.calculation) throw incomplete(checked.findings);
  return checked.calculation;
}

/**
 * `POST /corrections/:id/finalize` – a repeated request returns the finalized correction. The
 * correction is locked first, then its invoice: two corrections of one invoice wait for each
 * other, and the second is measured against what the first credited (R-KOR-04).
 */
export async function finalizeCorrection(
  ctx: Ctx,
  deps: InvoicesDeps,
  id: string,
  revision: number,
): Promise<Invoice> {
  const row = await requireCorrection(ctx, id, { lock: true });
  if (row.finalizedAt !== null) return requireInvoice(ctx, id);
  if (row.revision !== revision) throw staleError();
  const invoiceRow = await requireRow(ctx, row.correctsInvoiceId, { lock: true });
  if (invoiceRow.status === 'cancelled') throw alreadyCancelled();
  const origin = await originOf(ctx, invoiceRow, row.contactId);
  const content = contentOf(row, await repo.loadItems(ctx, id));
  const checked = await runCheck(ctx, origin, content);
  // A partial correction may have selected everything – the invoice is then cancelled, but the
  // document stays a partial correction (R-KOR-04); a cancellation is only `POST /cancel`.
  const calculation = acceptedCalculation(origin, checked);
  return finalizeRow(ctx, deps, origin, row, content, calculation);
}

/**
 * `POST /corrections/cancel` (COR-01, R-KOR-03): the cancellation over the whole invoice,
 * created and finalized in one transaction under the lock of the invoice. Refused for a
 * correction, a draft, a cancelled invoice (R-KOR-07) and one corrected in part already.
 */
export async function cancelInvoice(
  ctx: Ctx,
  deps: InvoicesDeps,
  request: {
    invoiceId: string;
    reason: string;
    invoiceDate?: string | undefined;
    contactId?: string | undefined;
  },
): Promise<Invoice> {
  const origin = await originOf(
    ctx,
    await requireRow(ctx, request.invoiceId, { lock: true }),
    request.contactId ?? null,
  );
  const blocker = cancelBlockerOf(origin);
  if (blocker === 'invoice_cancelled') throw alreadyCancelled();
  if (blocker === 'invoice_corrected') throw alreadyCorrected();
  const calculation = cancellationOf(origin.base);
  if (!calculation) throw totalExceeded(origin.row.grossCents - origin.base.creditedCents, 0);
  const content: CorrectionDraftContent = {
    reason: request.reason,
    invoiceDate: request.invoiceDate ?? ctx.clock.today(),
    ...(await defaultTexts(ctx, origin, 'cancellation')),
    items: calculation.items.map((line) => ({
      position: line.position,
      quantityMilli: -line.quantityMilli,
      unitPriceCents: line.unitPriceCents,
    })),
  };
  const checked = await runCheck(ctx, origin, content, calculation);
  if (checked.findings.length > 0) throw incomplete(checked.findings);
  const id = await insertCorrection(ctx, origin, 'cancellation', content, calculation);
  const row = await requireCorrection(ctx, id, { lock: true });
  return finalizeRow(ctx, deps, origin, row, content, calculation);
}

// ── refunds (for the bank matching of the allocation) ─────────────────────────────────────

/**
 * A refund paid to the customer lowers what the correction owes back by `cents` (> 0); a
 * negative `cents` takes a refund back. Never past 0, never above what the correction credited.
 */
export async function changeRefund(
  ctx: Ctx,
  correctionId: string,
  cents: number,
): Promise<Invoice> {
  const row = await requireCorrection(ctx, correctionId, { lock: true });
  if (row.finalizedAt === null || row.number === null) throw notFinalizedError();
  const openCents = row.openCents + cents;
  if (openCents > 0 || openCents < row.grossCents) throw refundExceeded();
  const refundDueCents = -openCents;
  const status = correctionStatus({ creditedCents: -row.grossCents, refundDueCents });
  await repo.setOpenAmount(ctx, correctionId, openCents, status);
  await ctx.emit(
    correctionEvents.CorrectionRefundChanged,
    { correctionId, invoiceId: row.correctsInvoiceId, refundDueCents, status },
    {
      entity: { type: 'invoice', id: correctionId },
      summary: `Erstattung zu ${KIND_TITLE[row.correctionKind]} ${row.number} geändert`,
      diff: { refundDueCents: { from: -row.openCents, to: refundDueCents } },
    },
  );
  return requireInvoice(ctx, correctionId);
}

// ── reading ─────────────────────────────────────────────────────────────────────────────────

/** A correction (draft or finalized); `null` for anything else of this workspace. */
export async function findCorrection(ctx: Ctx, id: string): Promise<Invoice | null> {
  const row = await repo.findRow(ctx, id);
  if (!row || row.kind !== 'correction') return null;
  return requireInvoice(ctx, id);
}

const cursorSchema = z.object({ t: z.string().max(20), v: z.string().max(100), i: z.uuid() });

const invalidCursor = (): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
    issues: [{ path: 'cursor', message: 'Invalid cursor' }],
  });

function decodeCursor(raw: string, tab: string): repo.PageCursor {
  try {
    const parsed = cursorSchema.parse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')));
    if (parsed.t !== tab) throw new Error('other tab');
    return { value: parsed.v, id: parsed.i };
  } catch {
    throw invalidCursor();
  }
}

/** `GET /corrections` – newest first, drafts first. */
export async function listCorrections(
  ctx: Ctx,
  query: CorrectionListQuery,
): Promise<{ items: CorrectionListItem[]; nextCursor?: string }> {
  const cursor = query.cursor ? decodeCursor(query.cursor, query.tab) : null;
  const rows = await repo.correctionListRows(
    ctx,
    {
      words: searchWords(query.q ?? ''),
      invoiceId: query.invoiceId,
      from: query.from,
      to: query.to,
    },
    query.tab,
    cursor,
    query.limit + 1,
  );
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  const items = page.flatMap((row): CorrectionListItem[] =>
    row.correctsInvoiceId && row.correctionKind && row.invoiceNumber
      ? [
          {
            id: row.id,
            correctionKind: row.correctionKind,
            status: row.status,
            number: row.number,
            invoiceId: row.correctsInvoiceId,
            invoiceNumber: row.invoiceNumber,
            contactId: row.contactId,
            recipientName: row.recipientName,
            subject: row.subject,
            invoiceDate: row.invoiceDate,
            grossCents: row.grossCents,
            refundDueCents: -row.openCents,
            finalizedAt: row.finalizedAt?.toISOString() ?? null,
            updatedAt: row.updatedAt.toISOString(),
          },
        ]
      : [],
  );
  const nextCursor =
    rows.length > query.limit && last
      ? Buffer.from(JSON.stringify({ t: query.tab, v: last.sortValue, i: last.id })).toString(
          'base64url',
        )
      : undefined;
  return { items, ...(nextCursor ? { nextCursor } : {}) };
}

/**
 * `GET /corrections/:id/pdf` – a finalized correction from its stored file (R-RE-05); a draft is
 * calculated against the invoice as it stands, marked as a draft and never stored.
 */
export async function correctionPdfResponse(
  ctx: Ctx,
  deps: InvoicesDeps,
  id: string,
  download: boolean,
): Promise<Response> {
  const disposition = download ? 'attachment' : 'inline';
  const row = await requireCorrection(ctx, id);
  if (row.finalizedAt !== null && row.pdfFileId !== null) {
    return fileResponse(await files.read(ctx, row.pdfFileId), disposition);
  }
  const origin = await originOf(ctx, await requireRow(ctx, row.correctsInvoiceId), row.contactId);
  const content = contentOf(row, await repo.loadItems(ctx, id));
  const calculation = partialCorrectionOf(origin.base, content.items).calculation;
  if (!calculation) throw invalidItem(0);
  const today = ctx.clock.today();
  const document = await documentOf(
    ctx,
    origin,
    row,
    content,
    calculation,
    null,
    await previewIssuer(ctx, today),
  );
  const bytes = await renderDocument(ctx, deps, document);
  return fileResponse(
    {
      ref: {
        id: row.id,
        name: pdfName(null, KIND_TITLE[row.correctionKind]),
        mime: 'application/pdf',
        sizeBytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        createdAt: ctx.clock.now().toISOString(),
      },
      bytes,
    },
    disposition,
  );
}
