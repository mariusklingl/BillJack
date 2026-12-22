// Drafts of receipts: create (empty, from a bank line, from a file), read, save (the whole
// content, optimistic by `revision`) and discard, plus the conversion between rows and the
// contract. A draft counts nowhere: saving raises no event, creating and discarding do. The
// total and the private parts are always calculated here (R-BEL-01, R-BEL-10, R-GELD-02).
import {
  receiptEvents,
  receiptItemDetailsSchema,
  reverseChargeAssumptionSchema,
  type Category,
  type CreateReceiptDraftRequest,
  type Receipt,
  type ReceiptDirection,
  type ReceiptDraftContent,
  type ReceiptDuplicate,
  type ReceiptItem,
  type ReceiptSource,
} from '@billjack/contracts';
import {
  draftFromTransaction,
  isOverdue,
  privateCents,
  receiptSearchText,
  receiptTotal,
} from '@billjack/domain';
import { notFound, type Ctx } from '../../kernel/index.ts';
import { getCategory } from '../categories/public.ts';
import { getContact } from '../contacts/public.ts';
import { getTransaction } from '../banking/public.ts';
import {
  finalizedError,
  invalidField,
  invalidReference,
  staleError,
  transactionNotOpen,
} from './errors.ts';
import * as repo from './repo.ts';

const DIRECTION_LABEL: Record<ReceiptDirection, string> = {
  expense: 'Ausgabenbeleg',
  income: 'Einnahmenbeleg',
};

// ── categories ──────────────────────────────────────────────────────────────────────────────

/**
 * The categories by ID, archived ones too; unknown IDs are left out. One after the other.
 *
 * CONTRACT-GAP: `getCategory` first makes sure the start categories exist, so it may write on the
 * very first call of a workspace – also inside a `GET`. Receipts only ask for IDs they already
 * hold, so the start categories exist by then; wanted: a read-only lookup in `categories/public.ts`.
 */
export async function loadCategories(
  ctx: Ctx,
  ids: Iterable<string | null>,
): Promise<Map<string, Category>> {
  const found = new Map<string, Category>();
  for (const id of new Set(ids)) {
    if (id === null) continue;
    const category = await getCategory(ctx, id);
    if (category) found.set(id, category);
  }
  return found;
}

// ── rows ↔ contract ────────────────────────────────────────────────────────────────────────

/** The draft content of a stored receipt. */
export function contentOf(
  row: repo.ReceiptRow,
  items: readonly repo.ItemRow[],
): ReceiptDraftContent {
  return {
    direction: row.direction,
    number: row.number,
    receiptDate: row.receiptDate,
    contactId: row.contactId,
    counterpartyName: row.counterpartyName,
    serviceDate: row.serviceDate,
    servicePeriodStart: row.servicePeriodStart,
    servicePeriodEnd: row.servicePeriodEnd,
    dueDate: row.dueDate,
    isRecurring: row.isRecurring,
    original:
      row.originalAmountCents !== null && row.originalCurrency !== null
        ? { amountCents: row.originalAmountCents, currency: row.originalCurrency }
        : null,
    reverseCharge: row.reverseCharge,
    reverseChargeBaseCents: row.rcBaseInputCents,
    paymentMethod: row.paymentMethod,
    paidOn: row.paidOn,
    selfMade:
      row.selfMadeOccasion !== null && row.selfMadeReason !== null
        ? { occasion: row.selfMadeOccasion, reason: row.selfMadeReason }
        : null,
    tags: row.tags,
    notes: row.notes,
    items: items.map((item) => ({
      categoryId: item.categoryId,
      amountCents: item.amountCents,
      description: item.description,
      privateSharePct: item.privateSharePct,
      details: receiptItemDetailsSchema.parse(item.details),
      statedTax:
        item.statedTaxRateBp !== null && item.statedTaxCents !== null
          ? { rateBp: item.statedTaxRateBp, cents: item.statedTaxCents }
          : null,
    })),
  };
}

function itemOf(item: repo.ItemRow, categories: ReadonlyMap<string, Category>): ReceiptItem {
  return {
    id: item.id,
    position: item.position,
    categoryId: item.categoryId,
    categoryName: item.categoryId === null ? null : (categories.get(item.categoryId)?.name ?? null),
    amountCents: item.amountCents,
    description: item.description,
    privateSharePct: item.privateSharePct,
    privateCents: item.privateCents,
    details: receiptItemDetailsSchema.parse(item.details),
    statedTax:
      item.statedTaxRateBp !== null && item.statedTaxCents !== null
        ? { rateBp: item.statedTaxRateBp, cents: item.statedTaxCents }
        : null,
  };
}

/**
 * The receipt as the API returns it; amounts are the stored ones, never recalculated. A cancelled
 * receipt owes nothing: its open amount is reported as 0 (the row keeps the total, which the
 * trigger needs to tell that nothing had been paid).
 */
export async function receiptOf(ctx: Ctx, row: repo.ReceiptRow): Promise<Receipt> {
  // One after the other: all queries of a request share the connection of its transaction.
  const items = await repo.loadItems(ctx, row.id);
  const categories = await loadCategories(
    ctx,
    items.map((item) => item.categoryId),
  );
  const file = row.fileId ? await repo.fileRefOf(ctx, row.fileId) : null;
  const cancelled = row.status === 'cancelled';
  const openCents = cancelled ? 0 : row.openCents;
  return {
    id: row.id,
    status: row.status,
    isOverdue:
      !cancelled && isOverdue({ openCents, dueDate: row.dueDate, today: ctx.clock.today() }),
    revision: row.revision,
    source: row.source,
    direction: row.direction,
    number: row.number,
    receiptDate: row.receiptDate,
    contactId: row.contactId,
    counterpartyName: row.counterpartyName,
    serviceDate: row.serviceDate,
    servicePeriodStart: row.servicePeriodStart,
    servicePeriodEnd: row.servicePeriodEnd,
    dueDate: row.dueDate,
    isRecurring: row.isRecurring,
    items: items.map((item) => itemOf(item, categories)),
    grossCents: row.grossCents,
    openCents,
    currency: 'EUR',
    original:
      row.originalAmountCents !== null && row.originalCurrency !== null
        ? { amountCents: row.originalAmountCents, currency: row.originalCurrency }
        : null,
    exchangeRate: row.exchangeRate,
    exchangeRateSource: row.exchangeRateSource,
    reverseCharge: row.reverseCharge,
    reverseChargeBaseCents: row.rcBaseInputCents,
    reverseChargeResult:
      row.rcBaseCents !== null && row.rcTaxCents !== null && row.rcPeriod !== null
        ? {
            baseCents: row.rcBaseCents,
            taxCents: row.rcTaxCents,
            period: row.rcPeriod,
            assumptions: reverseChargeAssumptionSchema.array().parse(row.rcAssumptions),
          }
        : null,
    paymentMethod: row.paymentMethod,
    paidOn: row.paidOn,
    selfMade:
      row.selfMadeOccasion !== null && row.selfMadeReason !== null
        ? { occasion: row.selfMadeOccasion, reason: row.selfMadeReason }
        : null,
    sourceTransactionId: row.sourceTransactionId,
    replacesReceiptId: row.replacesReceiptId,
    tags: row.tags,
    notes: row.notes,
    file,
    finalizedAt: row.finalizedAt?.toISOString() ?? null,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    cancelReason: row.cancelReason,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function requireRow(
  ctx: Ctx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<repo.ReceiptRow> {
  const row = await repo.findRow(ctx, id, options);
  if (!row) throw notFound('Receipt');
  return row;
}

export async function requireReceipt(ctx: Ctx, id: string): Promise<Receipt> {
  return receiptOf(ctx, await requireRow(ctx, id));
}

/** Columns of a receipt that follow from its content (total, search text, original amount). */
export function contentColumns(content: ReceiptDraftContent): Partial<repo.ReceiptValues> {
  return {
    direction: content.direction,
    number: content.number,
    receiptDate: content.receiptDate,
    contactId: content.contactId,
    counterpartyName: content.counterpartyName,
    serviceDate: content.serviceDate,
    servicePeriodStart: content.servicePeriodStart,
    servicePeriodEnd: content.servicePeriodEnd,
    dueDate: content.dueDate,
    isRecurring: content.isRecurring,
    originalAmountCents: content.original?.amountCents ?? null,
    originalCurrency: content.original?.currency ?? null,
    reverseCharge: content.reverseCharge,
    // R-BEL-05/R-KU-09: the base in EUR only belongs to § 13b in foreign currency.
    rcBaseInputCents:
      content.reverseCharge !== 'none' && content.original !== null
        ? (content.reverseChargeBaseCents ?? null)
        : null,
    paymentMethod: content.paymentMethod,
    paidOn: content.paidOn,
    selfMadeOccasion: content.selfMade?.occasion ?? null,
    selfMadeReason: content.selfMade?.reason ?? null,
    tags: content.tags,
    notes: content.notes,
    grossCents: receiptTotal(content.items),
    searchText: receiptSearchText({
      number: content.number,
      counterpartyName: content.counterpartyName,
      notes: content.notes,
      tags: content.tags,
      itemDescriptions: content.items.map((item) => item.description),
    }),
  };
}

export function itemColumns(content: ReceiptDraftContent): repo.ItemValues[] {
  return content.items.map((item, index) => ({
    position: index + 1,
    categoryId: item.categoryId,
    amountCents: item.amountCents,
    description: item.description,
    privateSharePct: item.privateSharePct,
    privateCents:
      item.amountCents === null ? 0 : privateCents(item.amountCents, item.privateSharePct),
    details: item.details,
    statedTaxRateBp: item.statedTax?.rateBp ?? null,
    statedTaxCents: item.statedTax?.cents ?? null,
  }));
}

// ── validation the schema cannot do ─────────────────────────────────────────────────────────

/**
 * What the database would refuse with a check violation, answered as a field error instead: day
 * and period together or inverted (R-BEL-09), more stated tax than amount (R-BEL-04).
 */
function assertStorable(content: ReceiptDraftContent, prefix: string): void {
  const { serviceDate, servicePeriodStart: start, servicePeriodEnd: end } = content;
  if (serviceDate !== null && (start !== null || end !== null)) {
    throw invalidField(
      `${prefix}serviceDate`,
      'A service date and a service period exclude each other',
    );
  }
  if (start !== null && end !== null && start > end) {
    throw invalidField(`${prefix}servicePeriodEnd`, 'The period ends before it starts');
  }
  content.items.forEach((item, index) => {
    if (item.statedTax !== null && item.statedTax.cents > (item.amountCents ?? 0)) {
      throw invalidField(
        `${prefix}items.${String(index)}.statedTax.cents`,
        'The stated tax is more than the amount',
      );
    }
  });
}

/** Contact and categories must exist in this workspace; a foreign ID looks like an unknown one. */
async function assertReferences(ctx: Ctx, content: ReceiptDraftContent, prefix: string) {
  if (content.contactId !== null && !(await getContact(ctx, content.contactId))) {
    throw invalidReference(`${prefix}contactId`);
  }
  const checked = new Set<string>();
  for (const [index, item] of content.items.entries()) {
    if (item.categoryId === null || checked.has(item.categoryId)) continue;
    if (!(await getCategory(ctx, item.categoryId))) {
      throw invalidReference(`${prefix}items.${String(index)}.categoryId`);
    }
    checked.add(item.categoryId);
  }
}

// ── drafts ─────────────────────────────────────────────────────────────────────────────────

export interface DraftOrigin {
  readonly source: ReceiptSource;
  readonly file?: { readonly id: string; readonly sha256: string } | null;
  readonly sourceTransactionId?: string | null;
  readonly replacesReceiptId?: string | null;
}

/** A new draft from the given content; raises `receipt.draft_created`. Returns its ID. */
export async function insertDraft(
  ctx: Ctx,
  content: ReceiptDraftContent,
  origin: DraftOrigin,
): Promise<string> {
  const id = await repo.insertReceipt(ctx, {
    ...contentColumns(content),
    source: origin.source,
    fileId: origin.file?.id ?? null,
    fileSha256: origin.file?.sha256 ?? null,
    sourceTransactionId: origin.sourceTransactionId ?? null,
    replacesReceiptId: origin.replacesReceiptId ?? null,
  });
  await repo.replaceItems(ctx, id, itemColumns(content));
  await ctx.emit(
    receiptEvents.ReceiptDraftCreated,
    {
      receiptId: id,
      direction: content.direction,
      source: origin.source,
      replacesReceiptId: origin.replacesReceiptId ?? null,
    },
    {
      entity: { type: 'receipt', id },
      summary: `Entwurf eines ${DIRECTION_LABEL[content.direction]}s angelegt`,
    },
  );
  return id;
}

/** An empty content: nothing chosen yet, bank as the way of payment. */
export function emptyContent(
  direction: ReceiptDirection,
  receiptDate: string | null,
): ReceiptDraftContent {
  return {
    direction,
    number: null,
    receiptDate,
    contactId: null,
    counterpartyName: null,
    serviceDate: null,
    servicePeriodStart: null,
    servicePeriodEnd: null,
    dueDate: null,
    isRecurring: false,
    original: null,
    reverseCharge: 'none',
    paymentMethod: 'bank',
    paidOn: null,
    selfMade: null,
    tags: [],
    notes: null,
    items: [],
  };
}

/**
 * A draft prefilled from a bank line (RCP-09): the line must exist in this workspace and still
 * have something to allocate – not fully allocated, not ignored.
 */
export async function createDraftFromTransaction(
  ctx: Ctx,
  transactionId: string,
): Promise<Receipt> {
  const transaction = await getTransaction(ctx, transactionId);
  if (!transaction) throw notFound('Transaction');
  if (transaction.state === 'allocated' || transaction.state === 'ignored') {
    throw transactionNotOpen();
  }
  const id = await insertDraft(ctx, draftFromTransaction(transaction), {
    source: 'transaction',
    sourceTransactionId: transaction.id,
  });
  return requireReceipt(ctx, id);
}

/**
 * A draft with a file that is already stored (the inbox: an attachment of a mail, an
 * e-invoice). The file must belong to this workspace; a prefilled content passes the same checks
 * as saving a draft. Never more than a draft – finalizing stays with a person.
 */
export async function createDraftWithFile(
  ctx: Ctx,
  input: {
    readonly fileId: string;
    readonly source: ReceiptSource;
    readonly direction: ReceiptDirection;
    readonly content: ReceiptDraftContent | null;
  },
): Promise<Receipt> {
  const file = await repo.fileRefOf(ctx, input.fileId);
  if (!file) throw notFound('File');
  const content = input.content ?? emptyContent(input.direction, null);
  if (input.content !== null) {
    assertStorable(content, 'content.');
    await assertReferences(ctx, content, 'content.');
  }
  const contact = content.contactId === null ? null : await getContact(ctx, content.contactId);
  const id = await insertDraft(
    ctx,
    { ...content, counterpartyName: content.counterpartyName ?? contact?.displayName ?? null },
    { source: input.source, file: { id: file.id, sha256: file.sha256 } },
  );
  return requireReceipt(ctx, id);
}

/** `POST /receipts` */
export async function createDraft(ctx: Ctx, request: CreateReceiptDraftRequest): Promise<Receipt> {
  if (request.source === 'transaction' && request.transactionId !== undefined) {
    return createDraftFromTransaction(ctx, request.transactionId);
  }
  const today = request.source === 'self_made' ? ctx.clock.today() : null;
  const id = await insertDraft(ctx, emptyContent(request.direction, today), {
    source: request.source === 'self_made' ? 'self_made' : 'manual',
  });
  return requireReceipt(ctx, id);
}

/**
 * `PUT /receipts/:id` – the whole content (automatic saving). Refused when finalized or when the
 * draft changed since `revision`. No event: a draft counts nowhere (R-BEL-03).
 */
export async function updateDraft(
  ctx: Ctx,
  id: string,
  revision: number,
  content: ReceiptDraftContent,
): Promise<Receipt> {
  const row = await requireRow(ctx, id, { lock: true });
  if (row.finalizedAt !== null) throw finalizedError();
  if (row.revision !== revision) throw staleError();
  assertStorable(content, 'content.');
  await assertReferences(ctx, content, 'content.');
  // The other side is set from the contact when one is chosen and no name is typed.
  const contact = content.contactId === null ? null : await getContact(ctx, content.contactId);
  const filled: ReceiptDraftContent = {
    ...content,
    counterpartyName: content.counterpartyName ?? contact?.displayName ?? null,
  };
  await repo.updateReceipt(ctx, id, { ...contentColumns(filled), revision: row.revision + 1 });
  await repo.replaceItems(ctx, id, itemColumns(filled));
  return requireReceipt(ctx, id);
}

/** `DELETE /receipts/:id` – drafts only. */
export async function discardDraft(ctx: Ctx, id: string): Promise<void> {
  const row = await requireRow(ctx, id, { lock: true });
  if (row.finalizedAt !== null) throw finalizedError();
  await repo.deleteDraft(ctx, id);
  await ctx.emit(
    receiptEvents.ReceiptDraftDiscarded,
    { receiptId: id },
    {
      entity: { type: 'receipt', id },
      summary: `Entwurf eines ${DIRECTION_LABEL[row.direction]}s verworfen`,
    },
  );
}

// ── duplicates ─────────────────────────────────────────────────────────────────────────────

const toDuplicate =
  (reason: ReceiptDuplicate['reason']) =>
  (row: repo.DuplicateRow): ReceiptDuplicate => ({
    receiptId: row.id,
    reason,
    status: row.status,
    number: row.number,
    counterpartyName: row.counterpartyName,
    receiptDate: row.receiptDate,
    grossCents: row.grossCents,
  });

/** Other receipts with the same file (any status) or the same number of the same other side. */
export async function duplicatesOf(ctx: Ctx, row: repo.ReceiptRow): Promise<ReceiptDuplicate[]> {
  const duplicates: ReceiptDuplicate[] = [];
  if (row.fileSha256 !== null) {
    duplicates.push(
      ...(await repo.sameFile(ctx, row.id, row.fileSha256)).map(toDuplicate('same_file')),
    );
  }
  if (row.number !== null && row.number.trim() !== '') {
    const rows = await repo.sameNumber(ctx, row.id, {
      number: row.number,
      contactId: row.contactId,
      counterpartyName: row.counterpartyName?.trim() || null,
    });
    duplicates.push(...rows.map(toDuplicate('same_number')));
  }
  return duplicates;
}
