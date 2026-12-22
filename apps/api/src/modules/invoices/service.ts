// Drafts of invoices: create, read, save (whole content, optimistic by `revision`), discard and
// duplicate, plus the helpers of the editor. A draft counts nowhere (R-RE-01): saving raises no
// event; creating and discarding do. Amounts are always calculated here (R-GELD-02/03).
import {
  DEFAULT_CONSUMER_DEFAULT_NOTICE,
  documentRecipientSchema,
  invoiceEvents,
  issuerSnapshotSchema,
  type DocumentIssuer,
  type DocumentKind,
  type DocumentLayout,
  type Invoice,
  type InvoiceContactDefaults,
  type InvoiceDraftContent,
  type InvoiceEditorContext,
  type InvoiceItem,
} from '@billjack/contracts';
import {
  calculateInvoice,
  dueDate,
  footerWithConsumerNotice,
  formatNumber,
  invoiceSearchText,
  isOverdue,
  multiplyByQuantity,
  suggestPlaceOfSupply,
  type InvoiceCalculation,
} from '@billjack/domain';
import {
  AppError,
  conflict,
  immutable,
  notFound,
  numbering,
  type Ctx,
} from '../../kernel/index.ts';
import { getProduct } from '../catalog/public.ts';
import { getBillingRecipient, getContact } from '../contacts/public.ts';
import {
  checkCompanyComplete,
  getDefaultPaymentTermDays,
  getIssuerSnapshot,
  getLayoutSettings,
  getTaxStatusAt,
  getTextTemplate,
} from '../settings/public.ts';
import * as repo from './repo.ts';

export type DraftSource = 'blank' | 'duplicate' | 'recurring' | 'correction' | 'offer';

/** The template and scheduled date a recurring draft bills (R-ABO-05). */
export interface RecurringOrigin {
  readonly templateId: string;
  readonly periodStart: string;
}

const KIND_LABEL: Record<DocumentKind, string> = {
  invoice: 'Rechnung',
  correction: 'Rechnungskorrektur',
};

// ── errors ──────────────────────────────────────────────────────────────────────────────────

export const finalizedError = (): AppError => immutable('The invoice is finalized');
export const staleError = (): AppError =>
  conflict('INVOICE_DRAFT_STALE', 'The draft was changed in the meantime');
export const notFinalizedError = (): AppError =>
  conflict('INVOICE_NOT_FINALIZED', 'The invoice is not finalized');
/** Corrections are edited, finalized and discarded under `/corrections`. */
export const isCorrectionError = (): AppError =>
  conflict('INVOICE_IS_CORRECTION', 'The document is a correction');

/** Refuses the actions of `/invoices` on a correction. */
export function refuseCorrection(row: repo.InvoiceRow): void {
  if (row.kind === 'correction') throw isCorrectionError();
}

const invalidReference = (path: string): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
    issues: [{ path, message: 'Unknown in this workspace' }],
  });

// ── rows ↔ contract ────────────────────────────────────────────────────────────────────────

/** The draft content of a stored invoice. */
export function contentOf(row: repo.InvoiceRow, items: readonly repo.InvoiceItemRow[]) {
  return {
    contactId: row.contactId,
    recipient: documentRecipientSchema.nullable().parse(row.recipient ?? null),
    placeOfSupply: row.placeOfSupply,
    invoiceDate: row.invoiceDate,
    serviceDate: row.serviceDate,
    servicePeriodStart: row.servicePeriodStart,
    servicePeriodEnd: row.servicePeriodEnd,
    paymentTermDays: row.paymentTermDays,
    reference: row.reference,
    subject: row.subject,
    headerText: row.headerText,
    footerText: row.footerText,
    items: items.map((item) => ({
      productId: item.productId,
      name: item.name,
      description: item.description,
      quantityMilli: repo.milliOf(item.quantity),
      unit: item.unit,
      unitPriceCents: item.unitPriceCents,
      discount: repo.discountOf(item.discountType, item.discountValue),
    })),
    totalDiscount: repo.discountOf(row.totalDiscountType, row.totalDiscountValue),
    paymentCode: row.paymentCode,
  } satisfies InvoiceDraftContent;
}

function itemOf(item: repo.InvoiceItemRow): InvoiceItem {
  const quantityMilli = repo.milliOf(item.quantity);
  const discount = repo.discountOf(item.discountType, item.discountValue);
  // What the discount took off: the line before the discount (quantity × price) minus after.
  const amountCents = multiplyByQuantity(item.unitPriceCents, quantityMilli);
  return {
    id: item.id,
    position: item.position,
    productId: item.productId,
    name: item.name,
    description: item.description,
    quantityMilli,
    unit: item.unit,
    unitPriceCents: item.unitPriceCents,
    discount,
    discountCents: amountCents - item.netCents,
    taxCode: item.taxCode,
    taxRateBp: item.taxRateBp,
    netCents: item.netCents,
    taxCents: item.taxCents,
    grossCents: item.grossCents,
  };
}

/** The invoice as the API returns it; amounts are the stored ones, never recalculated. */
export async function invoiceOf(ctx: Ctx, row: repo.InvoiceRow): Promise<Invoice> {
  // One after the other: all queries of a request share the connection of its transaction.
  const items = await repo.loadItems(ctx, row.id);
  const pdf = row.pdfFileId ? await repo.fileRefOf(ctx, row.pdfFileId) : null;
  const origin = row.correctsInvoiceId
    ? (await repo.originsOf(ctx, [row.correctsInvoiceId])).get(row.correctsInvoiceId)
    : undefined;
  const subtotalCents = items.reduce((sum, item) => sum + item.netCents, 0);
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    isOverdue: isOverdue({
      openCents: row.status === 'cancelled' ? 0 : row.openCents,
      dueDate: row.dueDate,
      today: ctx.clock.today(),
    }),
    number: row.number,
    revision: row.revision,
    contactId: row.contactId,
    recipient: documentRecipientSchema.nullable().parse(row.recipient ?? null),
    placeOfSupply: row.placeOfSupply,
    taxableDomestic: row.taxableDomestic,
    invoiceDate: row.invoiceDate,
    serviceDate: row.serviceDate,
    servicePeriodStart: row.servicePeriodStart,
    servicePeriodEnd: row.servicePeriodEnd,
    paymentTermDays: row.paymentTermDays,
    dueDate: row.dueDate,
    reference: row.reference,
    subject: row.subject,
    headerText: row.headerText,
    footerText: row.footerText,
    headerTextResolved: row.headerTextResolved,
    footerTextResolved: row.footerTextResolved,
    items: items.map(itemOf),
    subtotalCents,
    totalDiscount: repo.discountOf(row.totalDiscountType, row.totalDiscountValue),
    totalDiscountCents: subtotalCents - row.netCents,
    netCents: row.netCents,
    taxCents: row.taxCents,
    grossCents: row.grossCents,
    openCents: row.openCents,
    currency: 'EUR',
    taxMode: row.taxMode,
    issuer: issuerSnapshotSchema.nullable().parse(row.issuer ?? null),
    correction:
      row.correctsInvoiceId && row.correctionKind && origin?.number && origin.invoiceDate
        ? {
            invoiceId: row.correctsInvoiceId,
            invoiceNumber: origin.number,
            invoiceDate: origin.invoiceDate,
            kind: row.correctionKind,
            reason: row.correctionReason,
          }
        : null,
    recurringTemplateId: row.recurringTemplateId,
    recurringPeriodStart: row.recurringPeriodStart,
    paymentCode: row.paymentCode,
    finalizedAt: row.finalizedAt?.toISOString() ?? null,
    pdf,
    firstSentAt: row.firstSentAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function requireRow(
  ctx: Ctx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<repo.InvoiceRow> {
  const row = await repo.findRow(ctx, id, options);
  if (!row) throw notFound('Invoice');
  return row;
}

export async function requireInvoice(ctx: Ctx, id: string): Promise<Invoice> {
  return invoiceOf(ctx, await requireRow(ctx, id));
}

/** Columns of an invoice that follow from its content (amounts, due date, search text). */
export function contentColumns(
  content: InvoiceDraftContent,
  calculation: InvoiceCalculation,
  number: string | null,
) {
  const total = repo.discountColumns(content.totalDiscount);
  return {
    contactId: content.contactId,
    recipient: content.recipient,
    placeOfSupply: content.placeOfSupply,
    taxableDomestic: content.placeOfSupply === 'DE',
    invoiceDate: content.invoiceDate,
    serviceDate: content.serviceDate,
    servicePeriodStart: content.servicePeriodStart,
    servicePeriodEnd: content.servicePeriodEnd,
    paymentTermDays: content.paymentTermDays,
    dueDate: dueDate(content.invoiceDate, content.paymentTermDays),
    reference: content.reference,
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
      recipientName: content.recipient?.name ?? null,
      contactPerson: content.recipient?.contactPerson ?? null,
      subject: content.subject,
    }),
    // R-PAY-01: content without the switch leaves the stored one as it is.
    ...(content.paymentCode === undefined ? {} : { paymentCode: content.paymentCode }),
  } satisfies Partial<repo.InvoiceValues>;
}

export function itemColumns(
  content: InvoiceDraftContent,
  calculation: InvoiceCalculation,
): repo.ItemValues[] {
  return content.items.map((item, index) => {
    const line = calculation.items[index];
    if (!line) throw new Error('Calculation does not match the items');
    const discount = repo.discountColumns(item.discount);
    return {
      position: index + 1,
      productId: item.productId,
      name: item.name,
      description: item.description,
      quantity: repo.quantityOf(item.quantityMilli),
      unit: item.unit,
      unitPriceCents: item.unitPriceCents,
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

/** Contact and products must exist in this workspace; a foreign ID looks like an unknown one. */
async function assertReferences(ctx: Ctx, content: InvoiceDraftContent, prefix: string) {
  if (content.contactId !== null && !(await getContact(ctx, content.contactId))) {
    throw invalidReference(`${prefix}contactId`);
  }
  const checked = new Set<string>();
  for (const [index, item] of content.items.entries()) {
    if (item.productId === null || checked.has(item.productId)) continue;
    if (!(await getProduct(ctx, item.productId))) {
      throw invalidReference(`${prefix}items.${String(index)}.productId`);
    }
    checked.add(item.productId);
  }
}

/** Drafts are calculated in the small-business regime; finalizing applies the real one. */
const draftCalculation = (content: InvoiceDraftContent): InvoiceCalculation =>
  calculateInvoice(content.items, content.totalDiscount, null);

// ── drafts ─────────────────────────────────────────────────────────────────────────────────

/**
 * R-PAY-01: the GiroCode switch of a new draft – as the content says, else the setting of the
 * workspace (so recurring drafts get it without knowing about it). Never on a correction.
 */
async function paymentCodeOfNewDraft(
  ctx: Ctx,
  content: InvoiceDraftContent,
  kind: DocumentKind,
): Promise<boolean> {
  if (kind !== 'invoice') return false;
  return content.paymentCode ?? (await getLayoutSettings(ctx)).paymentCode;
}

/** A new draft from the given content (also for `public.ts`: duplicates, recurring, corrections). */
export async function createDraftFrom(
  ctx: Ctx,
  content: InvoiceDraftContent,
  source: DraftSource,
  kind: DocumentKind = 'invoice',
  recurring: RecurringOrigin | null = null,
): Promise<Invoice> {
  await assertReferences(ctx, content, '');
  const calculation = draftCalculation(content);
  const id = await repo.insertInvoice(ctx, {
    kind,
    ...contentColumns(content, calculation, null),
    paymentCode: await paymentCodeOfNewDraft(ctx, content, kind),
    ...(recurring
      ? {
          recurringTemplateId: recurring.templateId,
          recurringPeriodStart: recurring.periodStart,
        }
      : {}),
  });
  await repo.replaceItems(ctx, id, itemColumns(content, calculation));
  await ctx.emit(
    invoiceEvents.InvoiceDraftCreated,
    { invoiceId: id, kind, contactId: content.contactId, source },
    { entity: { type: 'invoice', id }, summary: `Entwurf einer ${KIND_LABEL[kind]} angelegt` },
  );
  return requireInvoice(ctx, id);
}

/**
 * R-MAHN-01: the notice for customers who are no business (§ 286 Abs. 3 BGB) – the workspace's
 * text, else the default – and whether it applies to the contact (`null`: no contact).
 */
export async function consumerNoticeOf(
  ctx: Ctx,
  contactId: string | null,
): Promise<{ text: string; applies: boolean }> {
  const text =
    (await getTextTemplate(ctx, 'consumer_default_notice'))?.body ??
    DEFAULT_CONSUMER_DEFAULT_NOTICE;
  if (contactId === null) return { text, applies: false };
  const contact = await getContact(ctx, contactId);
  return { text, applies: contact !== null && !contact.isBusiness };
}

/**
 * The footer a new invoice starts with: the default footer, for a customer who is no business
 * with the notice of R-MAHN-01. Existing drafts are never changed by it.
 */
export async function defaultFooterFor(ctx: Ctx, contactId: string | null): Promise<string | null> {
  const footer = (await getTextTemplate(ctx, 'invoice_footer'))?.body ?? null;
  const notice = await consumerNoticeOf(ctx, contactId);
  return footerWithConsumerNotice(footer, notice.text, notice.applies);
}

/** `POST /invoices`: today, the payment term and the default texts; with a contact its data. */
export async function createDraft(ctx: Ctx, contactId: string | undefined): Promise<Invoice> {
  const header = await getTextTemplate(ctx, 'invoice_header');
  let defaults: InvoiceContactDefaults | null = null;
  if (contactId !== undefined) {
    if (!(await getContact(ctx, contactId))) throw invalidReference('contactId');
    defaults = await contactDefaults(ctx, contactId);
  }
  return createDraftFrom(
    ctx,
    {
      contactId: contactId ?? null,
      recipient: defaults?.recipient ?? null,
      placeOfSupply: defaults?.placeOfSupply ?? 'DE',
      invoiceDate: ctx.clock.today(),
      serviceDate: null,
      servicePeriodStart: null,
      servicePeriodEnd: null,
      paymentTermDays: defaults?.paymentTermDays ?? (await getDefaultPaymentTermDays(ctx)),
      reference: null,
      subject: null,
      headerText: header?.body ?? null,
      footerText: await defaultFooterFor(ctx, contactId ?? null),
      items: [],
      totalDiscount: null,
    },
    'blank',
  );
}

/**
 * `PUT /invoices/:id` – the whole content (automatic saving). Refused when finalized or when the
 * draft changed since `revision`. No event: a draft counts nowhere (R-RE-01).
 */
export async function updateDraft(
  ctx: Ctx,
  id: string,
  revision: number,
  content: InvoiceDraftContent,
): Promise<Invoice> {
  const row = await requireRow(ctx, id, { lock: true });
  refuseCorrection(row);
  if (row.finalizedAt !== null) throw finalizedError();
  if (row.revision !== revision) throw staleError();
  await assertReferences(ctx, content, 'content.');
  const calculation = draftCalculation(content);
  await repo.updateInvoice(ctx, id, {
    ...contentColumns(content, calculation, null),
    revision: row.revision + 1,
  });
  await repo.replaceItems(ctx, id, itemColumns(content, calculation));
  return requireInvoice(ctx, id);
}

/** `DELETE /invoices/:id` – drafts only (R-RE-01, R-RE-04). */
export async function discardDraft(ctx: Ctx, id: string): Promise<void> {
  const row = await requireRow(ctx, id, { lock: true });
  refuseCorrection(row);
  if (row.finalizedAt !== null) throw finalizedError();
  await repo.deleteDraft(ctx, id);
  await ctx.emit(
    invoiceEvents.InvoiceDraftDiscarded,
    { invoiceId: id, kind: row.kind },
    { entity: { type: 'invoice', id }, summary: `Entwurf einer ${KIND_LABEL[row.kind]} verworfen` },
  );
}

/**
 * `POST /invoices/:id/duplicate` – a new draft from any invoice: recipient, place of supply,
 * subject, texts with their placeholders, items and discounts. Today's date, no service date,
 * no number. The GiroCode switch starts from the setting (R-PAY-01): invoices finalized before the
 * switch existed say `false` without anyone having chosen it.
 */
export async function duplicateInvoice(ctx: Ctx, id: string): Promise<Invoice> {
  const row = await requireRow(ctx, id);
  refuseCorrection(row);
  const { paymentCode: _paymentCode, ...source } = contentOf(row, await repo.loadItems(ctx, id));
  return createDraftFrom(
    ctx,
    {
      ...source,
      invoiceDate: ctx.clock.today(),
      serviceDate: null,
      servicePeriodStart: null,
      servicePeriodEnd: null,
      reference: null,
    },
    'duplicate',
  );
}

// ── helpers of the editor ──────────────────────────────────────────────────────────────────

/** `GET /invoices/contact-defaults` – what picking a contact puts into a draft. */
export async function contactDefaults(
  ctx: Ctx,
  contactId: string,
): Promise<InvoiceContactDefaults> {
  const recipient = await getBillingRecipient(ctx, contactId);
  return {
    recipient: {
      name: recipient.name,
      contactPerson: recipient.contactPerson,
      addressLines: recipient.addressLines.slice(0, 5),
      country: recipient.country,
      vatId: recipient.vatId,
      number: recipient.number,
    },
    paymentTermDays: recipient.paymentTermDays ?? (await getDefaultPaymentTermDays(ctx)),
    placeOfSupply: suggestPlaceOfSupply(recipient),
    greeting: recipient.greeting,
    email: recipient.email,
    consumerNotice: await consumerNoticeOf(ctx, contactId),
  };
}

/** The number finalizing would assign now (R-NUM-01: nothing is reserved). */
/** The number the next document would get; date variables of `date` (R-NUM-03), else today. */
export async function numberPreview(
  ctx: Ctx,
  kind: DocumentKind,
  date: string | null = null,
): Promise<string> {
  const sequence = await numbering.get(ctx, kind);
  return formatNumber(sequence.format, sequence.nextValue, date ?? ctx.clock.today());
}

export async function documentLayout(ctx: Ctx): Promise<DocumentLayout> {
  // The GiroCode switch is decided per document (R-PAY-01), it is no part of the look.
  const {
    updatedAt: _updatedAt,
    paymentCode: _paymentCode,
    ...layout
  } = await getLayoutSettings(ctx);
  return layout;
}

const EMPTY_ISSUER: DocumentIssuer = {
  name: '',
  nameAddition: null,
  owner: null,
  legalForm: null,
  addressLines: [],
  country: 'DE',
  phone: null,
  email: null,
  website: null,
  taxNumber: null,
  vatId: null,
  bank: null,
  logoFileId: null,
  smallBusinessNotice: null,
};

/**
 * The sender as of a day for previews: the snapshot of the settings when the company is
 * complete, else empty texts – never an error.
 */
export async function previewIssuer(ctx: Ctx, date: string): Promise<DocumentIssuer> {
  // CONTRACT-GAP: `settings/public.ts` offers the sender only as a complete snapshot
  // (`getIssuerSnapshot` throws `COMPANY_INCOMPLETE`). While the profile is incomplete the
  // preview shows an empty sender; wanted: a `getIssuerPreview(ctx, date)` with the parts that exist.
  try {
    const { taxStatus: _taxStatus, ...issuer } = await getIssuerSnapshot(ctx, date);
    return issuer;
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== 'COMPANY_INCOMPLETE') throw error;
    const status = await getTaxStatusAt(ctx, date);
    const notice =
      status?.regime === 'small_business'
        ? ((await getTextTemplate(ctx, 'small_business_notice'))?.body ?? null)
        : null;
    return { ...EMPTY_ISSUER, smallBusinessNotice: notice };
  }
}

/** `GET /invoices/editor-context` – what the live preview needs besides the draft (INV-08). */
export async function editorContext(ctx: Ctx): Promise<InvoiceEditorContext> {
  const today = ctx.clock.today();
  const issuer = await previewIssuer(ctx, today);
  const layout = await documentLayout(ctx);
  const status = await getTaxStatusAt(ctx, today);
  const { missing } = await checkCompanyComplete(ctx);
  return {
    issuer,
    layout,
    taxMode: status?.regime ?? null,
    companyMissing: missing,
    numberPreview: await numberPreview(ctx, 'invoice'),
    defaultPaymentTermDays: await getDefaultPaymentTermDays(ctx),
  };
}
