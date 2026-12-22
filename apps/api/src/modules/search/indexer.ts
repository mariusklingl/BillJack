// Keeps the index in step with the modules. A record is always read again from its module
// (`public.ts`) and written whole, so an event can be handled twice, late or out of order and the
// index still ends up as the module has it. The rebuild uses the same readers over all ids.
import type { Ctx } from '../../kernel/index.ts';
import * as banking from '../banking/public.ts';
import * as catalog from '../catalog/public.ts';
import * as contacts from '../contacts/public.ts';
import * as invoices from '../invoices/public.ts';
import * as receipts from '../receipts/public.ts';
import {
  contactDocument,
  invoiceDocument,
  productDocument,
  receiptDocument,
  transactionDocument,
  type IndexDocument,
} from './documents.ts';
import * as repo from './repo.ts';

const PAGE = 200;

async function store(
  ctx: Ctx,
  doc: IndexDocument | null,
  kinds: Parameters<typeof repo.removeDocument>[1],
  id: string,
): Promise<void> {
  if (doc) await repo.upsertDocument(ctx, doc);
  else await repo.removeDocument(ctx, kinds, id);
}

export async function indexContact(ctx: Ctx, id: string): Promise<void> {
  const contact = await contacts.getContact(ctx, id);
  await store(ctx, contact && contactDocument(contact), ['contact'], id);
}

export async function indexProduct(ctx: Ctx, id: string): Promise<void> {
  const product = await catalog.getProduct(ctx, id);
  await store(ctx, product && productDocument(product), ['product'], id);
}

export async function indexInvoice(ctx: Ctx, id: string): Promise<void> {
  const invoice = await invoices.getInvoice(ctx, id);
  await store(ctx, invoice && invoiceDocument(invoice), ['invoice', 'correction'], id);
}

export async function indexReceipt(ctx: Ctx, id: string): Promise<void> {
  const receipt = await receipts.getReceipt(ctx, id);
  await store(ctx, receipt && receiptDocument(receipt), ['receipt'], id);
}

export async function indexTransaction(ctx: Ctx, id: string): Promise<void> {
  const transaction = await banking.getTransaction(ctx, id);
  await store(ctx, transaction && transactionDocument(transaction), ['transaction'], id);
}

/** All movements of one import (`bank.imported`), a page at a time. */
export async function indexImport(ctx: Ctx, importId: string): Promise<void> {
  let after: string | null = null;
  for (;;) {
    const page = await banking.listTransactionsForIndex(ctx, { importId, after, limit: PAGE });
    for (const transaction of page)
      await repo.upsertDocument(ctx, transactionDocument(transaction));
    const last = page.at(-1);
    if (page.length < PAGE || !last) return;
    after = last.id;
  }
}

async function eachId(
  next: (after: string | null) => Promise<string[]>,
  visit: (id: string) => Promise<void>,
): Promise<void> {
  let after: string | null = null;
  for (;;) {
    const ids = await next(after);
    for (const id of ids) await visit(id);
    const last = ids.at(-1);
    if (ids.length < PAGE || last === undefined) return;
    after = last;
  }
}

/**
 * Builds the index of the workspace again from the modules and returns how many records it
 * holds. Raises no event (the nightly job calls it, too); a person's rebuild records itself. The result equals what the events built; it also heals what a lost event left behind.
 */
export async function rebuildIndex(ctx: Ctx): Promise<number> {
  await repo.clearWorkspace(ctx);
  await eachId(
    (after) => contacts.listContactIds(ctx, after, PAGE),
    (id) => indexContact(ctx, id),
  );
  await eachId(
    (after) => catalog.listProductIds(ctx, after, PAGE),
    (id) => indexProduct(ctx, id),
  );
  await eachId(
    (after) => invoices.listFinalizedInvoiceIds(ctx, after, PAGE),
    (id) => indexInvoice(ctx, id),
  );
  await eachId(
    (after) => receipts.listFinalizedReceiptIds(ctx, after, PAGE),
    (id) => indexReceipt(ctx, id),
  );
  let after: string | null = null;
  for (;;) {
    const page = await banking.listTransactionsForIndex(ctx, { after, limit: PAGE });
    for (const transaction of page)
      await repo.upsertDocument(ctx, transactionDocument(transaction));
    const last = page.at(-1);
    if (page.length < PAGE || !last) break;
    after = last.id;
  }
  return repo.countDocuments(ctx);
}
