// The documents an allocation settles, seen through the `public.ts` of their modules: invoices,
// corrections (rows of invoices, refunds through `credit-notes`) and receipts. This file decides
// which money settles what (R-ZUO-03) and passes payments and refunds on to the owning module,
// which keeps its open amount under its own row lock.
import type { DocumentTargetType, Invoice, Receipt } from '@billjack/contracts';
import type { MatchDocument } from '@billjack/domain';
import type { Ctx } from '../../kernel/index.ts';
import * as creditNotes from '../credit-notes/public.ts';
import * as invoices from '../invoices/public.ts';
import * as receipts from '../receipts/public.ts';

export interface TargetDocument {
  readonly type: DocumentTargetType;
  readonly id: string;
  readonly isCorrection: boolean;
  /** Finalized, not cancelled: it can take money. */
  readonly isOpenForMoney: boolean;
  /** Which money settles it: `in` for invoices and income, `out` for expenses and refunds. */
  readonly settledBy: 'in' | 'out';
  /** What can still be paid (a correction: refunded), positive; 0 when nothing is open. */
  readonly openCents: number;
  readonly grossCents: number;
  readonly number: string | null;
  readonly contactId: string | null;
  readonly counterpartyName: string | null;
  readonly documentDate: string | null;
  readonly dueDate: string | null;
  readonly original: { readonly amountCents: number; readonly currency: string } | null;
  /**
   * Regularly recurring (R-EUR-06): a receipt marked so (R-BEL-09) or an invoice a recurring
   * template made. A correction never is.
   */
  readonly isRecurring: boolean;
  readonly serviceDate: string | null;
  readonly servicePeriodStart: string | null;
  readonly servicePeriodEnd: string | null;
}

export function fromInvoice(invoice: Invoice): TargetDocument {
  const isCorrection = invoice.kind === 'correction';
  return {
    type: 'invoice',
    id: invoice.id,
    isCorrection,
    isOpenForMoney: invoice.finalizedAt !== null && invoice.status !== 'cancelled',
    settledBy: isCorrection ? 'out' : 'in',
    // A correction owes a refund of −openCents (R-KOR-05).
    openCents: isCorrection ? Math.max(0, -invoice.openCents) : Math.max(0, invoice.openCents),
    grossCents: Math.abs(invoice.grossCents),
    number: invoice.number,
    contactId: invoice.contactId,
    counterpartyName: invoice.recipient?.name ?? null,
    documentDate: invoice.invoiceDate,
    dueDate: invoice.dueDate,
    original: null,
    // § 11 Abs. 1 Satz 2 EStG holds for recurring income too – the monthly payment of a
    // maintenance contract is the textbook case.
    isRecurring: !isCorrection && invoice.recurringTemplateId !== null,
    serviceDate: invoice.serviceDate,
    servicePeriodStart: invoice.servicePeriodStart,
    servicePeriodEnd: invoice.servicePeriodEnd,
  };
}

export function fromReceipt(receipt: Receipt): TargetDocument {
  return {
    type: 'receipt',
    id: receipt.id,
    isCorrection: false,
    isOpenForMoney: receipt.finalizedAt !== null && receipt.cancelledAt === null,
    settledBy: receipt.direction === 'income' ? 'in' : 'out',
    openCents: receipt.openCents,
    grossCents: receipt.grossCents,
    number: receipt.number,
    contactId: receipt.contactId,
    counterpartyName: receipt.counterpartyName,
    documentDate: receipt.receiptDate,
    dueDate: receipt.dueDate,
    original: receipt.original,
    isRecurring: receipt.isRecurring,
    serviceDate: receipt.serviceDate,
    servicePeriodStart: receipt.servicePeriodStart,
    servicePeriodEnd: receipt.servicePeriodEnd,
  };
}

/** The document; `null` if unknown in this workspace (another workspace looks the same). */
export async function loadTarget(
  ctx: Ctx,
  target: { readonly type: DocumentTargetType; readonly id: string },
): Promise<TargetDocument | null> {
  if (target.type === 'invoice') {
    const invoice = await invoices.getInvoice(ctx, target.id);
    return invoice ? fromInvoice(invoice) : null;
  }
  const receipt = await receipts.getReceipt(ctx, target.id);
  return receipt ? fromReceipt(receipt) : null;
}

/**
 * What a line of this direction does to the document (R-ZUO-03): settle it (`payment`), get money
 * back on it (`refund`), or nothing that makes sense (`null`). Invoices are only paid, corrections
 * only refunded; a receipt can be both (a card refund lowers the expense, ALC-10).
 */
export function kindFor(doc: TargetDocument, direction: 'in' | 'out'): 'payment' | 'refund' | null {
  if (doc.type === 'invoice') {
    if (doc.settledBy !== direction) return null;
    return doc.isCorrection ? 'refund' : 'payment';
  }
  return doc.settledBy === direction ? 'payment' : 'refund';
}

/**
 * Passes the effect of an allocation on to the owning module (locks the document there).
 * `effect` is the change of what is settled: positive = more settled, negative = taken back.
 * A refund on a receipt changes nothing on the receipt: it lowers the expense in the EÜR, the
 * receipt stays paid.
 */
export async function applyEffect(
  ctx: Ctx,
  doc: { readonly type: DocumentTargetType; readonly id: string; readonly isCorrection: boolean },
  kind: 'payment' | 'refund' | 'writeoff' | 'discount',
  cents: number,
  direction: 'settle' | 'revert',
): Promise<void> {
  if (doc.type === 'receipt') {
    if (kind === 'refund') return;
    if (direction === 'settle') await receipts.applyPayment(ctx, doc.id, cents);
    else await receipts.revertPayment(ctx, doc.id, cents);
    return;
  }
  if (doc.isCorrection) {
    if (direction === 'settle') await creditNotes.applyRefund(ctx, doc.id, cents);
    else await creditNotes.revertRefund(ctx, doc.id, cents);
    return;
  }
  if (direction === 'settle') await invoices.applyPayment(ctx, doc.id, cents);
  else await invoices.revertPayment(ctx, doc.id, cents);
}

/** The document as the matching sees it. */
export function asMatchDocument(doc: TargetDocument): MatchDocument {
  return {
    type: doc.type,
    id: doc.id,
    isCorrection: doc.isCorrection,
    number: doc.number,
    contactId: doc.contactId,
    counterpartyName: doc.counterpartyName,
    documentDate: doc.documentDate,
    dueDate: doc.dueDate,
    grossCents: doc.grossCents,
    openCents: doc.openCents,
    original: doc.original,
    settledBy: doc.settledBy,
    kind: doc.type === 'invoice' && doc.isCorrection ? 'refund' : 'payment',
  };
}

/**
 * Every open document of the workspace, as the matching sees it: open invoices, corrections that
 * owe a refund, open receipts (read one by one for their foreign amount). Sequential reads.
 */
export async function openDocuments(ctx: Ctx): Promise<TargetDocument[]> {
  const documents: TargetDocument[] = [];
  for (const kind of ['invoice', 'correction'] as const) {
    for (const item of await invoices.listOpenInvoices(ctx, { kind })) {
      const isCorrection = kind === 'correction';
      const openCents = isCorrection ? -item.openCents : item.openCents;
      if (item.finalizedAt === null || openCents <= 0) continue;
      documents.push({
        type: 'invoice',
        id: item.id,
        isCorrection,
        isOpenForMoney: true,
        settledBy: isCorrection ? 'out' : 'in',
        openCents,
        grossCents: Math.abs(item.grossCents),
        number: item.number,
        contactId: item.contactId,
        counterpartyName: item.recipientName,
        documentDate: item.invoiceDate,
        dueDate: item.dueDate,
        original: null,
        isRecurring: false,
        serviceDate: null,
        servicePeriodStart: null,
        servicePeriodEnd: null,
      });
    }
  }
  for (const item of await receipts.listOpenReceipts(ctx)) {
    const receipt = await receipts.getReceipt(ctx, item.id);
    if (!receipt) continue;
    const doc = fromReceipt(receipt);
    if (doc.isOpenForMoney && doc.openCents > 0) documents.push(doc);
  }
  return documents;
}
