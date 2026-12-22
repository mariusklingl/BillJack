// Offers: drafts (create, read, save by `revision`, discard, new version),
// the check, finalizing, accepting and rejecting. An offer is no booking record – nothing here
// touches turnover, EÜR or matching. Amounts are always calculated here (R-GELD-02/03).
import {
  DEFAULT_OFFER_VALIDITY_DAYS,
  documentRecipientSchema,
  issuerSnapshotSchema,
  offerEvents,
  type DocumentIssuer,
  type DocumentLayout,
  type DocumentSnapshot,
  type InvoiceDraftContent,
  type Offer,
  type OfferCheck,
  type OfferCheckCode,
  type OfferCheckFinding,
  type OfferDraftContent,
  type OfferItem,
  type OfferStatus,
  type TaxRegime,
} from '@billjack/contracts';
import {
  addDays,
  buildDocumentSnapshot,
  calculateInvoice,
  checkInvoice,
  formatNumber,
  INVOICE_PLACEHOLDER_KEYS,
  invoiceSearchText,
  multiplyByQuantity,
  suggestPlaceOfSupply,
  type DocumentContent,
  type InvoiceCalculation,
} from '@billjack/domain';
import {
  AppError,
  conflict,
  files,
  immutable,
  notFound,
  numbering,
  type Ctx,
} from '../../kernel/index.ts';
import { getProduct } from '../catalog/public.ts';
import { getBillingRecipient, getContact } from '../contacts/public.ts';
import {
  checkCompanyComplete,
  getIssuerSnapshot,
  getLayoutSettings,
  getTaxStatusAt,
  getTextTemplate,
} from '../settings/public.ts';
import type { OffersDeps } from './deps.ts';
import * as repo from './repo.ts';

// ── errors ──────────────────────────────────────────────────────────────────────────────────

export const staleError = (): AppError =>
  conflict('OFFER_DRAFT_STALE', 'The draft was changed in the meantime');
export const statusConflict = (status: OfferStatus): AppError =>
  new AppError(409, 'OFFER_STATUS_CONFLICT', 'The action does not fit the status of the offer', {
    status,
  });
const incomplete = (findings: OfferCheckFinding[]): AppError =>
  new AppError(422, 'OFFER_INCOMPLETE', 'The offer is not complete', { findings });
export const pdfFailed = (): AppError =>
  new AppError(502, 'OFFER_PDF_FAILED', 'The PDF could not be created');
const invalidReference = (path: string): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
    issues: [{ path, message: 'Unknown in this workspace' }],
  });

// ── default texts ───────────────────────────────────────────────────────────────────────────

// CONTRACT-GAP: the settings have no text templates of offers (`TEXT_TEMPLATE_KINDS`); a new draft
// starts with these sentences, which the person changes in the editor.
export const DEFAULT_OFFER_HEADER =
  '{{contact.greeting}},\n\nvielen Dank für die Anfrage. Gern biete ich die folgenden Leistungen an:';
export const DEFAULT_OFFER_FOOTER =
  'Über eine Zusage freue ich mich.\n\nViele Grüße\n{{company.owner}}';

/** Placeholders an offer may use: none about due dates, payment terms or corrections. */
export const OFFER_PLACEHOLDER_KEYS: readonly string[] = INVOICE_PLACEHOLDER_KEYS.filter(
  (key) => !key.startsWith('invoice.'),
);

// ── rows ↔ contract ────────────────────────────────────────────────────────────────────────

export function contentOf(
  row: repo.OfferRow,
  items: readonly repo.OfferItemRow[],
): OfferDraftContent {
  return {
    contactId: row.contactId,
    recipient: documentRecipientSchema.nullable().parse(row.recipient ?? null),
    placeOfSupply: row.placeOfSupply,
    offerDate: row.offerDate,
    validUntil: row.validUntil,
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
  };
}

function itemOf(item: repo.OfferItemRow): OfferItem {
  const quantityMilli = repo.milliOf(item.quantity);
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
    discount: repo.discountOf(item.discountType, item.discountValue),
    discountCents: amountCents - item.netCents,
    taxCode: item.taxCode,
    taxRateBp: item.taxRateBp,
    netCents: item.netCents,
    taxCents: item.taxCents,
    grossCents: item.grossCents,
  };
}

/** Open, and the last valid day lies before today. */
export const isExpired = (
  row: Pick<repo.OfferRow, 'status' | 'validUntil'>,
  today: string,
): boolean => row.status === 'open' && row.validUntil !== null && row.validUntil < today;

/** The offer as the API returns it; amounts are the stored ones, never recalculated. */
export async function offerOf(ctx: Ctx, row: repo.OfferRow): Promise<Offer> {
  // One after the other: all queries of a request share the connection of its transaction.
  const items = await repo.loadItems(ctx, row.id);
  const pdf = row.pdfFileId ? await repo.fileRefOf(ctx, row.pdfFileId) : null;
  const next = row.status === 'superseded' ? await repo.findNextVersion(ctx, row.id) : null;
  const subtotalCents = items.reduce((sum, item) => sum + item.netCents, 0);
  return {
    id: row.id,
    status: row.status,
    isExpired: isExpired(row, ctx.clock.today()),
    number: row.number,
    revision: row.revision,
    version: row.version,
    previousOfferId: row.previousOfferId,
    supersededById: next?.id ?? null,
    contactId: row.contactId,
    recipient: documentRecipientSchema.nullable().parse(row.recipient ?? null),
    issuer: issuerSnapshotSchema.nullable().parse(row.issuer ?? null),
    placeOfSupply: row.placeOfSupply,
    offerDate: row.offerDate,
    validUntil: row.validUntil,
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
    currency: 'EUR',
    taxMode: row.taxMode,
    finalizedAt: row.finalizedAt?.toISOString() ?? null,
    pdf,
    sentAt: row.sentAt?.toISOString() ?? null,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    invoiceId: row.invoiceId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function requireRow(
  ctx: Ctx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<repo.OfferRow> {
  const row = await repo.findRow(ctx, id, options);
  if (!row) throw notFound('Offer');
  return row;
}

export async function requireOffer(ctx: Ctx, id: string): Promise<Offer> {
  return offerOf(ctx, await requireRow(ctx, id));
}

/** Drafts are calculated in the small-business regime; finalizing applies the real one. */
const draftCalculation = (content: OfferDraftContent): InvoiceCalculation =>
  calculateInvoice(content.items, content.totalDiscount, null);

function contentColumns(
  content: OfferDraftContent,
  calculation: InvoiceCalculation,
  number: string | null,
) {
  const total = repo.discountColumns(content.totalDiscount);
  return {
    contactId: content.contactId,
    recipient: content.recipient,
    placeOfSupply: content.placeOfSupply,
    offerDate: content.offerDate,
    validUntil: content.validUntil,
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
  } satisfies Partial<repo.OfferValues>;
}

function itemColumns(
  content: OfferDraftContent,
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
async function assertReferences(ctx: Ctx, content: OfferDraftContent, prefix: string) {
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

// ── the document ───────────────────────────────────────────────────────────────────────────

/** The offer in the shape of a printed document: the offer date stands where the invoice date would. */
export function documentContentOf(content: OfferDraftContent): DocumentContent {
  return {
    recipient: content.recipient,
    placeOfSupply: content.placeOfSupply,
    invoiceDate: content.offerDate,
    serviceDate: null,
    servicePeriodStart: null,
    servicePeriodEnd: null,
    paymentTermDays: null,
    reference: content.reference,
    subject: content.subject,
    headerText: content.headerText,
    footerText: content.footerText,
    items: content.items,
    totalDiscount: content.totalDiscount,
  };
}

/** Builds the sheet; `null` greeting when the offer has no contact. */
export async function buildOfferDocument(
  ctx: Ctx,
  content: OfferDraftContent,
  number: string | null,
  issuer: DocumentIssuer,
  taxMode: TaxRegime | null,
): Promise<DocumentSnapshot> {
  const greeting = content.contactId
    ? (await getBillingRecipient(ctx, content.contactId)).greeting
    : null;
  return buildDocumentSnapshot({
    number,
    content: documentContentOf(content),
    issuer,
    taxMode,
    greeting,
  });
}

export async function documentLayout(ctx: Ctx): Promise<DocumentLayout> {
  const {
    updatedAt: _updatedAt,
    paymentCode: _paymentCode,
    ...layout
  } = await getLayoutSettings(ctx);
  return layout;
}

async function logoOf(
  ctx: Ctx,
  fileId: string | null,
): Promise<{ bytes: Uint8Array; mime: 'image/png' | 'image/jpeg' } | null> {
  if (fileId === null) return null;
  const { ref, bytes } = await files.read(ctx, fileId);
  return ref.mime === 'image/png' || ref.mime === 'image/jpeg' ? { bytes, mime: ref.mime } : null;
}

/** Lays out an offer with the letterhead and logo of the workspace. */
export async function renderOffer(
  ctx: Ctx,
  deps: OffersDeps,
  document: DocumentSnapshot,
  validUntil: string | null,
): Promise<Uint8Array> {
  const layout = await documentLayout(ctx);
  const logo = await logoOf(ctx, document.issuer.logoFileId);
  try {
    return await deps.renderPdf({ document, validUntil }, layout, { logo });
  } catch {
    // The renderer's message may quote the document; it is neither logged nor returned.
    throw pdfFailed();
  }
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

/** The sender as of a day for previews; empty texts while the company profile is incomplete. */
export async function previewIssuer(ctx: Ctx, date: string): Promise<DocumentIssuer> {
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

// ── drafts ─────────────────────────────────────────────────────────────────────────────────

async function insertDraft(
  ctx: Ctx,
  content: OfferDraftContent,
  previous: repo.OfferRow | null,
): Promise<Offer> {
  await assertReferences(ctx, content, '');
  const calculation = draftCalculation(content);
  const id = await repo.insertOffer(ctx, {
    ...contentColumns(content, calculation, null),
    version: previous ? previous.version + 1 : 1,
    previousOfferId: previous?.id ?? null,
  });
  await repo.replaceItems(ctx, id, itemColumns(content, calculation));
  await ctx.emit(
    offerEvents.OfferDraftCreated,
    {
      offerId: id,
      contactId: content.contactId,
      source: previous ? 'revision' : 'blank',
      previousOfferId: previous?.id ?? null,
    },
    {
      entity: { type: 'offer', id },
      summary: previous
        ? 'Neue Version eines Angebots angelegt'
        : 'Entwurf eines Angebots angelegt',
    },
  );
  return requireOffer(ctx, id);
}

/** `POST /offers`: today, valid for `DEFAULT_OFFER_VALIDITY_DAYS`, the default texts. */
export async function createDraft(ctx: Ctx, contactId: string | undefined): Promise<Offer> {
  let recipient: OfferDraftContent['recipient'] = null;
  let placeOfSupply: OfferDraftContent['placeOfSupply'] = 'DE';
  if (contactId !== undefined) {
    if (!(await getContact(ctx, contactId))) throw invalidReference('contactId');
    const billing = await getBillingRecipient(ctx, contactId);
    recipient = {
      name: billing.name,
      contactPerson: billing.contactPerson,
      addressLines: billing.addressLines.slice(0, 5),
      country: billing.country,
      vatId: billing.vatId,
      number: billing.number,
    };
    placeOfSupply = suggestPlaceOfSupply(billing);
  }
  const today = ctx.clock.today();
  return insertDraft(
    ctx,
    {
      contactId: contactId ?? null,
      recipient,
      placeOfSupply,
      offerDate: today,
      validUntil: addDays(today, DEFAULT_OFFER_VALIDITY_DAYS),
      reference: null,
      subject: null,
      headerText: DEFAULT_OFFER_HEADER,
      footerText: DEFAULT_OFFER_FOOTER,
      items: [],
      totalDiscount: null,
    },
    null,
  );
}

/** `PUT /offers/:id` – the whole content of a draft; no event (a draft counts nowhere). */
export async function updateDraft(
  ctx: Ctx,
  id: string,
  revision: number,
  content: OfferDraftContent,
): Promise<Offer> {
  const row = await requireRow(ctx, id, { lock: true });
  if (row.finalizedAt !== null) throw immutable('The offer is finalized');
  if (row.revision !== revision) throw staleError();
  await assertReferences(ctx, content, 'content.');
  const calculation = draftCalculation(content);
  await repo.updateOffer(ctx, id, {
    ...contentColumns(content, calculation, null),
    revision: row.revision + 1,
  });
  await repo.replaceItems(ctx, id, itemColumns(content, calculation));
  return requireOffer(ctx, id);
}

/** `DELETE /offers/:id` – drafts only. */
export async function discardDraft(ctx: Ctx, id: string): Promise<void> {
  const row = await requireRow(ctx, id, { lock: true });
  if (row.finalizedAt !== null) throw immutable('The offer is finalized');
  await repo.deleteDraft(ctx, id);
  await ctx.emit(
    offerEvents.OfferDraftDiscarded,
    { offerId: id },
    { entity: { type: 'offer', id }, summary: 'Entwurf eines Angebots verworfen' },
  );
}

/**
 * `POST /offers/:id/revise` – a new version of an open or rejected offer: a draft with the same
 * content, today's date and a fresh validity. It replaces the old one when it is finalized. Asked
 * again while that draft exists, it answers with the same draft.
 */
export async function reviseOffer(
  ctx: Ctx,
  id: string,
): Promise<{ offer: Offer; created: boolean }> {
  const row = await requireRow(ctx, id, { lock: true });
  if (row.status !== 'open' && row.status !== 'rejected') throw statusConflict(row.status);
  const existing = await repo.findNextVersion(ctx, id);
  if (existing) return { offer: await offerOf(ctx, existing), created: false };
  const today = ctx.clock.today();
  const source = contentOf(row, await repo.loadItems(ctx, id));
  const offer = await insertDraft(
    ctx,
    {
      ...source,
      offerDate: today,
      validUntil: addDays(today, DEFAULT_OFFER_VALIDITY_DAYS),
    },
    row,
  );
  return { offer, created: true };
}

// ── check and finalize ─────────────────────────────────────────────────────────────────────

const KEPT_CODES: ReadonlySet<string> = new Set<OfferCheckCode>([
  'company_incomplete',
  'tax_regime_not_supported',
  'contact_missing',
  'recipient_name_missing',
  'recipient_address_missing',
  'recipient_country_missing',
  'recipient_vat_id_missing',
  'place_of_supply_mismatch',
  'subject_missing',
  'items_missing',
  'item_name_missing',
  'item_quantity_invalid',
  'discount_too_large',
  'total_negative',
  'tax_statement_in_text',
  'unknown_placeholder',
]);
const isOfferCode = (code: string): code is OfferCheckCode => KEPT_CODES.has(code);

interface CheckResult {
  readonly findings: OfferCheckFinding[];
  readonly taxMode: TaxRegime | null;
  readonly calculation: InvoiceCalculation;
}

/**
 * What finalizing needs. The rules of the invoice check that fit an offer are reused (sender,
 * recipient, place of supply, items, texts – R-RE-02, R-KU-08, R-KU-10); dates are checked here.
 */
async function runCheck(ctx: Ctx, content: OfferDraftContent): Promise<CheckResult> {
  const date = content.offerDate ?? ctx.clock.today();
  const status = await getTaxStatusAt(ctx, date);
  const taxMode = status?.regime ?? null;
  const calculation = draftCalculation(content);
  const { missing } = await checkCompanyComplete(ctx);
  // As an invoice: one service day and a payment term are set, so only what an offer shares is
  // reported; the invoice-only findings (dates, threshold, e-mail) are dropped below.
  const asInvoice: InvoiceDraftContent = {
    ...documentContentOf(content),
    contactId: content.contactId,
    invoiceDate: date,
    serviceDate: date,
    paymentTermDays: 0,
  };
  const findings: OfferCheckFinding[] = [];
  for (const finding of checkInvoice({
    content: asInvoice,
    calculation,
    companyMissing: missing,
    taxMode,
    lastInvoice: null,
    threshold: null,
    billingEmail: '',
    placeholderKeys: OFFER_PLACEHOLDER_KEYS,
  })) {
    if (finding.severity !== 'blocker' || !isOfferCode(finding.code)) continue;
    const detail = finding.detail
      ? {
          ...(finding.detail.missing ? { missing: finding.detail.missing } : {}),
          ...(finding.detail.excerpt ? { excerpt: finding.detail.excerpt } : {}),
        }
      : undefined;
    findings.push({ code: finding.code, path: finding.path, ...(detail ? { detail } : {}) });
  }
  if (content.offerDate === null) findings.push({ code: 'offer_date_missing', path: 'offerDate' });
  if (content.validUntil === null) {
    findings.push({ code: 'valid_until_missing', path: 'validUntil' });
  } else if (content.offerDate !== null && content.validUntil < content.offerDate) {
    findings.push({ code: 'valid_until_before_offer_date', path: 'validUntil' });
  }
  return { findings, taxMode, calculation };
}

async function numberPreview(ctx: Ctx): Promise<string> {
  const sequence = await numbering.get(ctx, 'offer');
  return formatNumber(sequence.format, sequence.nextValue, ctx.clock.today());
}

/** `GET /offers/:id/check` – reads only. */
export async function checkDraft(ctx: Ctx, id: string): Promise<OfferCheck> {
  const row = await requireRow(ctx, id);
  if (row.finalizedAt !== null) throw statusConflict(row.status);
  const { findings } = await runCheck(ctx, contentOf(row, await repo.loadItems(ctx, id)));
  return { ready: findings.length === 0, findings, numberPreview: await numberPreview(ctx) };
}

/**
 * `POST /offers/:id/finalize` – one transaction: lock → check → sender of the offer date →
 * number → document → PDF → store → write → event. Anything thrown rolls everything back, the
 * number included. A new version replaces its predecessor here (status `superseded`).
 */
export async function finalizeOffer(
  ctx: Ctx,
  deps: OffersDeps,
  id: string,
  revision: number,
): Promise<Offer> {
  const row = await requireRow(ctx, id, { lock: true });
  if (row.finalizedAt !== null) return offerOf(ctx, row);
  if (row.revision !== revision) throw staleError();
  const content = contentOf(row, await repo.loadItems(ctx, id));
  const { findings } = await runCheck(ctx, content);
  if (findings.length > 0) throw incomplete(findings);
  const offerDate = content.offerDate;
  const validUntil = content.validUntil;
  if (offerDate === null || validUntil === null) throw incomplete(findings);

  // The predecessor must still be open or rejected (it may have been accepted meanwhile).
  const previous = row.previousOfferId
    ? await requireRow(ctx, row.previousOfferId, { lock: true })
    : null;
  if (previous && previous.status !== 'open' && previous.status !== 'rejected') {
    throw statusConflict(previous.status);
  }

  const { taxStatus, ...issuer } = await getIssuerSnapshot(ctx, offerDate);
  const taxMode = taxStatus.regime;
  const calculation = calculateInvoice(content.items, content.totalDiscount, taxMode);
  // A start value set below a number in use (R-NUM-05) must not hand it out again: step over it.
  const { formatted: number } = await numbering.next(ctx, 'offer', {
    isTaken: (candidate) => repo.numberInUse(ctx, candidate),
    // R-NUM-03: the date variables are those of the offer date.
    date: offerDate,
  });
  const document = await buildOfferDocument(ctx, content, number, issuer, taxMode);
  const bytes = await renderOffer(ctx, deps, document, validUntil);
  const pdf = await files.store(ctx, {
    bytes,
    originalName: `Angebot ${number}.pdf`,
    allowedMimeTypes: ['application/pdf'],
  });

  // Items first: once `finalized_at` is set, the trigger locks them.
  await repo.replaceItems(ctx, id, itemColumns(content, calculation));
  await repo.updateOffer(ctx, id, {
    ...contentColumns(content, calculation, number),
    status: 'open',
    number,
    finalizedAt: ctx.clock.now(),
    issuer: { ...issuer, taxStatus },
    recipient: document.recipient,
    taxMode,
    headerTextResolved: document.headerText,
    footerTextResolved: document.footerText,
    pdfFileId: pdf.id,
    pdfSha256: pdf.sha256,
  });
  if (previous) await repo.updateOffer(ctx, previous.id, { status: 'superseded' });

  await ctx.emit(
    offerEvents.OfferFinalized,
    {
      offerId: id,
      contactId: content.contactId,
      offerDate,
      validUntil,
      grossCents: calculation.grossCents,
      pdfFileId: pdf.id,
      supersededOfferId: previous?.id ?? null,
    },
    { entity: { type: 'offer', id }, summary: `Angebot ${number} festgeschrieben` },
  );
  return requireOffer(ctx, id);
}

// ── decisions ──────────────────────────────────────────────────────────────────────────────

/** `POST /offers/:id/accept` and `/reject` – an open offer only; a second identical call is fine. */
export async function decideOffer(
  ctx: Ctx,
  id: string,
  decision: 'accepted' | 'rejected',
): Promise<Offer> {
  const row = await requireRow(ctx, id, { lock: true });
  if (row.status === decision) return offerOf(ctx, row);
  if (row.status !== 'open') throw statusConflict(row.status);
  await repo.updateOffer(ctx, id, { status: decision, decidedAt: ctx.clock.now() });
  const entity = { type: 'offer', id };
  if (decision === 'accepted') {
    await ctx.emit(
      offerEvents.OfferAccepted,
      { offerId: id },
      { entity, summary: `Angebot ${row.number ?? ''} angenommen` },
    );
  } else {
    await ctx.emit(
      offerEvents.OfferRejected,
      { offerId: id },
      { entity, summary: `Angebot ${row.number ?? ''} abgelehnt` },
    );
  }
  return requireOffer(ctx, id);
}
