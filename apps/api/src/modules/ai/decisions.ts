// Accepting and rejecting suggestions – always a click of a person. Accepting a receipt
// suggestion fills the draft through the receipts module (its checks and revision apply); it
// never finalizes. Only empty fields are filled: what the person typed stays. A suggestion about a
// bank line is only recorded as decided here – applying it is the allocation's work.
import type {
  AiDecisionResponse,
  Receipt,
  ReceiptDraftContent,
  ReceiptDraftItem,
  ReceiptProposal,
} from '@billjack/contracts';
import { notFound, type Ctx } from '../../kernel/index.ts';
import { getContact } from '../contacts/public.ts';
import { getReceipt, updateReceiptDraft } from '../receipts/public.ts';
import { subjectNotEditable, suggestionDecided } from './errors.ts';
import * as repo from './repo.ts';
import { decide, toSuggestion } from './suggestions.ts';

/** The content of a receipt as a draft saves it. */
export function draftContentOf(receipt: Receipt): ReceiptDraftContent {
  return {
    direction: receipt.direction,
    number: receipt.number,
    receiptDate: receipt.receiptDate,
    contactId: receipt.contactId,
    counterpartyName: receipt.counterpartyName,
    serviceDate: receipt.serviceDate,
    servicePeriodStart: receipt.servicePeriodStart,
    servicePeriodEnd: receipt.servicePeriodEnd,
    dueDate: receipt.dueDate,
    isRecurring: receipt.isRecurring,
    original: receipt.original,
    reverseCharge: receipt.reverseCharge,
    paymentMethod: receipt.paymentMethod,
    paidOn: receipt.paidOn,
    selfMade: receipt.selfMade,
    tags: receipt.tags,
    notes: receipt.notes,
    items: receipt.items.map((item) => ({
      categoryId: item.categoryId,
      amountCents: item.amountCents,
      description: item.description,
      privateSharePct: item.privateSharePct,
      details: item.details,
      statedTax: item.statedTax,
    })),
  };
}

const emptyItem = (item: ReceiptDraftItem): boolean =>
  item.amountCents === null && item.categoryId === null && item.description === null;

/** The items a proposal brings; a total without items becomes one item with the total. */
function proposedItems(proposal: ReceiptProposal): ReceiptDraftItem[] {
  const item = (
    amountCents: number | null,
    categoryId: string | null,
    description: string | null,
  ): ReceiptDraftItem => ({
    categoryId: categoryId ?? proposal.categoryId,
    amountCents,
    description,
    privateSharePct: 0,
    details: {},
    statedTax: null,
  });
  if (proposal.items.length > 0) {
    return proposal.items.map((line) => item(line.amountCents, line.categoryId, line.description));
  }
  if (proposal.grossCents !== null || proposal.categoryId !== null) {
    return [item(proposal.grossCents, null, null)];
  }
  return [];
}

/**
 * The draft with the proposal filled in – only where the draft is empty. Items are taken only
 * when the draft has none with content. Pure, so it is tested without a database.
 */
export function fillDraft(
  content: ReceiptDraftContent,
  proposal: ReceiptProposal,
): ReceiptDraftContent {
  const noPeriod = content.servicePeriodStart === null && content.servicePeriodEnd === null;
  const items = content.items.every(emptyItem) ? proposedItems(proposal) : content.items;
  return {
    ...content,
    number: content.number ?? proposal.number,
    receiptDate: content.receiptDate ?? proposal.receiptDate,
    dueDate: content.dueDate ?? proposal.dueDate,
    serviceDate: content.serviceDate ?? (noPeriod ? proposal.serviceDate : null),
    contactId: content.contactId ?? proposal.contactId,
    counterpartyName: content.counterpartyName ?? proposal.counterpartyName,
    original: content.original ?? proposal.original,
    items: items.length > 0 ? items : content.items,
  };
}

async function requireOpenSuggestion(ctx: Ctx, id: string): Promise<repo.SuggestionRow> {
  const row = await repo.findSuggestion(ctx, id, { lock: true });
  if (!row) throw notFound('Suggestion');
  if (row.status !== 'open') throw suggestionDecided();
  return row;
}

/**
 * `POST /ai/suggestions/:id/accept`. For a receipt: fills the draft (based on `revision` when
 * given – a draft changed since → `RECEIPT_DRAFT_STALE`) and records the decision; a receipt that
 * is no draft any more → `AI_SUBJECT_NOT_EDITABLE`.
 */
export async function acceptSuggestion(
  ctx: Ctx,
  id: string,
  revision: number | undefined,
): Promise<AiDecisionResponse> {
  const row = await requireOpenSuggestion(ctx, id);
  const suggestion = toSuggestion(row);
  let receipt: Receipt | null = null;
  if (suggestion.proposal.kind === 'receipt' && row.subjectId !== null) {
    const current = await getReceipt(ctx, row.subjectId);
    if (!current || current.status !== 'draft') throw subjectNotEditable();
    // A contact that no longer exists is not filled in.
    const proposal = suggestion.proposal;
    const contactId =
      proposal.contactId !== null && (await getContact(ctx, proposal.contactId)) !== null
        ? proposal.contactId
        : null;
    receipt = await updateReceiptDraft(
      ctx,
      current.id,
      revision ?? current.revision,
      fillDraft(draftContentOf(current), { ...proposal, contactId }),
    );
  }
  const decided = await decide(ctx, row, 'accepted');
  return { suggestion: toSuggestion(decided), receipt };
}

/** `POST /ai/suggestions/:id/reject` – records the decision; nothing else changes. */
export async function rejectSuggestion(ctx: Ctx, id: string): Promise<AiDecisionResponse> {
  const row = await requireOpenSuggestion(ctx, id);
  const decided = await decide(ctx, row, 'rejected');
  return { suggestion: toSuggestion(decided), receipt: null };
}
