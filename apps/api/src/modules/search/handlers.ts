// The event handlers of the search module: the index follows the other modules, and the
// activities are written from their events. Every handler reads the record again from its module
// (`public.ts`), so the events carry no names – and a handler run twice changes nothing.
import {
  allocationEvents,
  bankingEvents,
  catalogEvents,
  contactEvents,
  correctionEvents,
  invoiceEvents,
  mailEvents,
  receiptEvents,
  recurringEvents,
  type ActivityEntityType,
  type ActivityKind,
  type ActivityRef,
  type EventDefinition,
  type EventEnvelope,
} from '@billjack/contracts';
import { recordActivity, type Ctx, type EventHandler } from '../../kernel/index.ts';
import * as invoices from '../invoices/public.ts';
import * as receipts from '../receipts/public.ts';
import {
  indexContact,
  indexImport,
  indexInvoice,
  indexProduct,
  indexReceipt,
  indexTransaction,
} from './indexer.ts';

function handler<Definition extends EventDefinition>(
  name: string,
  event: Definition,
  handle: (ctx: Ctx, envelope: EventEnvelope<Definition>) => Promise<void>,
): EventHandler<Definition> {
  return { name, event, handle };
}

// ── the index ───────────────────────────────────────────────────────────────────────────────

export const indexHandlers: readonly EventHandler[] = [
  handler('search.index_contact_created', contactEvents.ContactCreated, (ctx, e) =>
    indexContact(ctx, e.payload.contactId),
  ),
  handler('search.index_contact_updated', contactEvents.ContactUpdated, (ctx, e) =>
    indexContact(ctx, e.payload.contactId),
  ),
  handler('search.index_contact_archived', contactEvents.ContactArchived, (ctx, e) =>
    indexContact(ctx, e.payload.contactId),
  ),
  handler('search.index_contact_unarchived', contactEvents.ContactUnarchived, (ctx, e) =>
    indexContact(ctx, e.payload.contactId),
  ),
  handler('search.index_product_created', catalogEvents.ProductCreated, (ctx, e) =>
    indexProduct(ctx, e.payload.productId),
  ),
  handler('search.index_product_updated', catalogEvents.ProductUpdated, (ctx, e) =>
    indexProduct(ctx, e.payload.productId),
  ),
  handler('search.index_product_archived', catalogEvents.ProductArchived, (ctx, e) =>
    indexProduct(ctx, e.payload.productId),
  ),
  handler('search.index_product_unarchived', catalogEvents.ProductUnarchived, (ctx, e) =>
    indexProduct(ctx, e.payload.productId),
  ),
  handler('search.index_invoice_finalized', invoiceEvents.InvoiceFinalized, (ctx, e) =>
    indexInvoice(ctx, e.payload.invoiceId),
  ),
  handler(
    'search.index_invoice_open_amount_changed',
    invoiceEvents.InvoiceOpenAmountChanged,
    (ctx, e) => indexInvoice(ctx, e.payload.invoiceId),
  ),
  handler('search.index_invoice_paid', invoiceEvents.InvoicePaid, (ctx, e) =>
    indexInvoice(ctx, e.payload.invoiceId),
  ),
  handler('search.index_invoice_cancelled', invoiceEvents.InvoiceCancelled, (ctx, e) =>
    indexInvoice(ctx, e.payload.invoiceId),
  ),
  handler(
    'search.index_correction_refund_changed',
    correctionEvents.CorrectionRefundChanged,
    (ctx, e) => indexInvoice(ctx, e.payload.correctionId),
  ),
  handler('search.index_receipt_finalized', receiptEvents.ReceiptFinalized, (ctx, e) =>
    indexReceipt(ctx, e.payload.receiptId),
  ),
  handler(
    'search.index_receipt_open_amount_changed',
    receiptEvents.ReceiptOpenAmountChanged,
    (ctx, e) => indexReceipt(ctx, e.payload.receiptId),
  ),
  handler('search.index_receipt_paid', receiptEvents.ReceiptPaid, (ctx, e) =>
    indexReceipt(ctx, e.payload.receiptId),
  ),
  handler('search.index_receipt_cancelled', receiptEvents.ReceiptCancelled, (ctx, e) =>
    indexReceipt(ctx, e.payload.receiptId),
  ),
  handler('search.index_bank_imported', bankingEvents.BankImported, (ctx, e) =>
    indexImport(ctx, e.payload.importId),
  ),
  handler('search.index_bank_transaction_recorded', bankingEvents.TransactionRecorded, (ctx, e) =>
    indexTransaction(ctx, e.payload.transactionId),
  ),
  handler(
    'search.index_bank_transaction_state_changed',
    bankingEvents.TransactionStateChanged,
    (ctx, e) => indexTransaction(ctx, e.payload.transactionId),
  ),
];

// ── the activities ──────────────────────────────────────────────────────────────────────────

interface Spec {
  readonly entityType: ActivityEntityType;
  readonly entityId: string;
  readonly contactId: string | null;
  readonly kind: ActivityKind;
  readonly ref?: ActivityRef;
}

async function write(ctx: Ctx, envelope: EventEnvelope, spec: Spec): Promise<void> {
  await recordActivity(ctx, {
    ...spec,
    occurredAt: new Date(envelope.occurredAt),
    actor: envelope.actor,
    sourceEventId: envelope.id,
  });
}

/** The contact and number of an invoice (or correction) – read again, the event has neither. */
async function invoiceFacts(ctx: Ctx, invoiceId: string) {
  const invoice = await invoices.getInvoice(ctx, invoiceId);
  return {
    contactId: invoice?.contactId ?? null,
    ref: {
      ...(invoice ? { documentKind: invoice.kind } : {}),
      ...(invoice?.number ? { number: invoice.number } : {}),
    } satisfies ActivityRef,
  };
}

async function receiptContact(ctx: Ctx, receiptId: string): Promise<string | null> {
  return (await receipts.getReceipt(ctx, receiptId))?.contactId ?? null;
}

const fieldNames = (fields: readonly string[]): string[] =>
  fields.slice(0, 40).map((field) => field.slice(0, 60));

async function contactActivity(
  ctx: Ctx,
  envelope: EventEnvelope,
  contactId: string,
  kind: ActivityKind,
  ref: ActivityRef = {},
): Promise<void> {
  await write(ctx, envelope, {
    entityType: 'contact',
    entityId: contactId,
    contactId: null,
    kind,
    ref,
  });
}

async function allocationActivity(
  ctx: Ctx,
  envelope: EventEnvelope,
  payload: {
    readonly targetType: string;
    readonly targetId: string;
    readonly kind: string;
    readonly source: string;
    readonly amountCents: number;
  },
  kind: 'payment_allocated' | 'payment_released',
): Promise<void> {
  const ref = {
    amountCents: payload.amountCents,
    allocationKind: payload.kind,
    allocationSource: payload.source,
  };
  if (payload.targetType === 'invoice') {
    const facts = await invoiceFacts(ctx, payload.targetId);
    await write(ctx, envelope, {
      entityType: 'invoice',
      entityId: payload.targetId,
      contactId: facts.contactId,
      kind,
      ref: { ...facts.ref, ...ref },
    });
  } else if (payload.targetType === 'receipt') {
    await write(ctx, envelope, {
      entityType: 'receipt',
      entityId: payload.targetId,
      contactId: await receiptContact(ctx, payload.targetId),
      kind,
      ref,
    });
  }
}

export const activityHandlers: readonly EventHandler[] = [
  handler('search.activity_contact_created', contactEvents.ContactCreated, (ctx, e) =>
    contactActivity(ctx, e, e.payload.contactId, 'contact_created'),
  ),
  handler('search.activity_contact_updated', contactEvents.ContactUpdated, (ctx, e) =>
    contactActivity(ctx, e, e.payload.contactId, 'contact_updated', {
      fields: fieldNames(e.payload.fields),
    }),
  ),
  handler('search.activity_contact_archived', contactEvents.ContactArchived, (ctx, e) =>
    contactActivity(ctx, e, e.payload.contactId, 'contact_archived'),
  ),
  handler('search.activity_contact_unarchived', contactEvents.ContactUnarchived, (ctx, e) =>
    contactActivity(ctx, e, e.payload.contactId, 'contact_unarchived'),
  ),
  handler('search.activity_invoice_finalized', invoiceEvents.InvoiceFinalized, (ctx, e) =>
    write(ctx, e, {
      entityType: 'invoice',
      entityId: e.payload.invoiceId,
      contactId: e.payload.contactId,
      kind: 'document_finalized',
      ref: {
        documentKind: e.payload.kind,
        number: e.payload.number,
        amountCents: e.payload.grossCents,
      },
    }),
  ),
  handler('search.activity_invoice_paid', invoiceEvents.InvoicePaid, async (ctx, e) => {
    const facts = await invoiceFacts(ctx, e.payload.invoiceId);
    await write(ctx, e, {
      entityType: 'invoice',
      entityId: e.payload.invoiceId,
      contactId: facts.contactId,
      kind: 'document_paid',
      ref: { ...facts.ref, number: e.payload.number, amountCents: e.payload.grossCents },
    });
  }),
  handler('search.activity_invoice_cancelled', invoiceEvents.InvoiceCancelled, async (ctx, e) => {
    const facts = await invoiceFacts(ctx, e.payload.invoiceId);
    await write(ctx, e, {
      entityType: 'invoice',
      entityId: e.payload.invoiceId,
      contactId: facts.contactId,
      kind: 'document_cancelled',
      ref: {
        ...facts.ref,
        number: e.payload.number,
        relatedId: e.payload.correctionId,
        correctionKind: 'cancellation',
      },
    });
  }),
  // A cancellation raises `invoice.cancelled` as well; only a partial correction is noted here.
  handler(
    'search.activity_correction_finalized',
    correctionEvents.CorrectionFinalized,
    async (ctx, e) => {
      if (e.payload.correctionKind === 'cancellation') return;
      const facts = await invoiceFacts(ctx, e.payload.invoiceId);
      await write(ctx, e, {
        entityType: 'invoice',
        entityId: e.payload.invoiceId,
        contactId: facts.contactId,
        kind: 'document_corrected',
        ref: {
          ...facts.ref,
          relatedId: e.payload.correctionId,
          correctionKind: e.payload.correctionKind,
          amountCents: e.payload.creditedCents,
        },
      });
    },
  ),
  handler('search.activity_mail_sent', mailEvents.MailSent, async (ctx, e) => {
    const facts = await invoiceFacts(ctx, e.payload.entityId);
    await write(ctx, e, {
      entityType: 'invoice',
      entityId: e.payload.entityId,
      contactId: facts.contactId,
      kind: 'document_sent',
      ref: facts.ref,
    });
  }),
  handler('search.activity_mail_failed', mailEvents.MailFailed, async (ctx, e) => {
    const facts = await invoiceFacts(ctx, e.payload.entityId);
    await write(ctx, e, {
      entityType: 'invoice',
      entityId: e.payload.entityId,
      contactId: facts.contactId,
      kind: 'document_send_failed',
      ref: facts.ref,
    });
  }),
  handler('search.activity_allocation_created', allocationEvents.AllocationCreated, (ctx, e) =>
    allocationActivity(ctx, e, e.payload, 'payment_allocated'),
  ),
  handler('search.activity_allocation_reversed', allocationEvents.AllocationReversed, (ctx, e) =>
    allocationActivity(ctx, e, e.payload, 'payment_released'),
  ),
  handler('search.activity_receipt_finalized', receiptEvents.ReceiptFinalized, (ctx, e) =>
    write(ctx, e, {
      entityType: 'receipt',
      entityId: e.payload.receiptId,
      contactId: e.payload.contactId,
      kind: 'document_finalized',
      ref: { amountCents: e.payload.grossCents },
    }),
  ),
  handler('search.activity_receipt_paid', receiptEvents.ReceiptPaid, async (ctx, e) =>
    write(ctx, e, {
      entityType: 'receipt',
      entityId: e.payload.receiptId,
      contactId: await receiptContact(ctx, e.payload.receiptId),
      kind: 'document_paid',
      ref: { amountCents: e.payload.grossCents },
    }),
  ),
  handler('search.activity_receipt_cancelled', receiptEvents.ReceiptCancelled, async (ctx, e) =>
    write(ctx, e, {
      entityType: 'receipt',
      entityId: e.payload.receiptId,
      contactId: await receiptContact(ctx, e.payload.receiptId),
      kind: 'document_cancelled',
      ref: e.payload.replacementId === null ? {} : { relatedId: e.payload.replacementId },
    }),
  ),
  handler(
    'search.activity_recurring_run_completed',
    recurringEvents.RecurringRunCompleted,
    async (ctx, e) => {
      const facts = await invoiceFacts(ctx, e.payload.invoiceId);
      await write(ctx, e, {
        entityType: 'invoice',
        entityId: e.payload.invoiceId,
        contactId: facts.contactId,
        kind: 'recurring_run',
        ref: { ...facts.ref, relatedId: e.payload.templateId },
      });
    },
  ),
];
