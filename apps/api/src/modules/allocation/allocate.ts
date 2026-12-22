// Allocating (ALC-03 … ALC-06, ALC-10, R-ZUO-01 … R-ZUO-09): a bank line settles documents,
// is booked on a category, a small rest is written off, an allocation is released by a
// counter-entry. Everything of one action runs in ONE transaction with a fixed lock order – first
// the bank line (`FOR UPDATE`), then the documents in ascending ID order – so two allocations at
// the same time never deadlock and never exceed an amount. The database checks the sum again
// (migration `allocation_guards`).
import {
  allocationEvents,
  MAX_DISCOUNT_BP,
  type Allocation,
  type AllocateRequest,
  type AllocationKind,
  type AllocationResult,
  type AllocationSource,
  type CloseRestRequest,
  type DirectBookingRequest,
  suggestionProposalSchema,
  type ReverseAllocationRequest,
  type Transaction,
} from '@billjack/contracts';
import { directionOf, divideRoundHalfUp, tenDayRule } from '@billjack/domain';
import { notFound, type Ctx } from '../../kernel/index.ts';
import * as banking from '../banking/public.ts';
import * as categories from '../categories/public.ts';
import * as receipts from '../receipts/public.ts';
import * as settings from '../settings/public.ts';
import { applyEffect, kindFor, loadTarget, type TargetDocument } from './documents.ts';
import {
  alreadyReversed,
  directionMismatch,
  directNotAllowed,
  discountNotAllowed,
  exceedsDocument,
  exceedsTransaction,
  invalidField,
  isReversal,
  isUniqueViolation,
  periodLocked,
  refundExceedsPaid,
  suggestionNotOpen,
  targetNotOpen,
  transactionNotOpen,
  writeoffLimit,
} from './errors.ts';
import * as repo from './repo.ts';

// ── shapes ──────────────────────────────────────────────────────────────────────────────────

const targetIdOf = (row: repo.AllocationRow): string =>
  row.invoiceId ?? row.receiptId ?? row.categoryId ?? '';

export function toAllocation(row: repo.AllocationRow, reversedBy: string | null): Allocation {
  return {
    id: row.id,
    transactionId: row.transactionId,
    targetType: row.targetType,
    targetId: targetIdOf(row),
    kind: row.kind,
    amountCents: row.amountCents,
    recognizedOn: row.recognizedOn,
    recognizedReason: row.recognizedReason,
    source: row.source,
    ruleId: row.ruleId,
    suggestionId: row.suggestionId,
    reversesAllocationId: row.reversesAllocationId,
    reversedByAllocationId: reversedBy,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Rows of one owner (bank line, invoice, receipt) with the counter-entry of each. */
export function allocationsWithReversals(rows: readonly repo.AllocationRow[]): Allocation[] {
  const reversedBy = new Map<string, string>();
  for (const row of rows) {
    if (row.reversesAllocationId !== null) reversedBy.set(row.reversesAllocationId, row.id);
  }
  return rows.map((row) => toAllocation(row, reversedBy.get(row.id) ?? null));
}

const lineState = (transaction: Transaction) => ({
  id: transaction.id,
  openCents: transaction.openCents,
  state: transaction.state,
});

// ── shared steps ────────────────────────────────────────────────────────────────────────────

/** The bank line, locked; it must have something left to allocate. */
async function lockOpenLine(ctx: Ctx, transactionId: string): Promise<Transaction> {
  const line = await banking.lockTransaction(ctx, transactionId);
  if (!line) throw notFound('Transaction');
  if (line.state === 'ignored' || line.openCents === 0) throw transactionNotOpen();
  return line;
}

/** R-ZUO-08: the year of the day must be open. */
export async function assertYearOpen(ctx: Ctx, day: string): Promise<void> {
  const year = Number(day.slice(0, 4));
  if (await repo.isYearLocked(ctx, year)) throw periodLocked(year);
}

interface Recognition {
  readonly recognizedOn: string;
  readonly reason: string | null;
  readonly tenDayRule: boolean;
}

interface RecognitionRequest {
  readonly recognizedOn?: string | undefined;
  readonly recognizedReason?: string | undefined;
  readonly applyTenDayRule: boolean;
}

/**
 * R-ZUO-07: the booking day, unless the user names another day (with a reason) or the ten-day
 * rule moves a recurring receipt or a recurring invoice (R-EUR-06; the user can opt out). The
 * refund of a correction is never moved.
 */
export function recognitionFor(
  bookingDate: string,
  request: RecognitionRequest,
  doc: TargetDocument | null,
): Recognition {
  if (request.recognizedOn !== undefined) {
    if (request.recognizedOn === bookingDate) {
      return { recognizedOn: bookingDate, reason: null, tenDayRule: false };
    }
    if (request.recognizedReason === undefined) {
      throw invalidField('recognizedReason', 'Required when recognizedOn is not the booking day');
    }
    return {
      recognizedOn: request.recognizedOn,
      reason: request.recognizedReason,
      tenDayRule: false,
    };
  }
  if (request.applyTenDayRule && doc !== null && !doc.isCorrection) {
    const moved = tenDayRule({
      paidOn: bookingDate,
      isRecurring: doc.isRecurring,
      dueDate: doc.dueDate,
      serviceDate: doc.serviceDate,
      servicePeriodStart: doc.servicePeriodStart,
      servicePeriodEnd: doc.servicePeriodEnd,
    });
    if (moved) return { recognizedOn: moved.recognizedOn, reason: moved.reason, tenDayRule: true };
  }
  return { recognizedOn: bookingDate, reason: null, tenDayRule: false };
}

/** What was paid on a receipt and not refunded yet (positive). */
async function paidOnReceipt(ctx: Ctx, receiptId: string): Promise<number> {
  let payments = 0;
  let refunds = 0;
  for (const row of await repo.allocationsOf(ctx, { receiptId })) {
    if (row.kind === 'payment') payments += row.amountCents;
    if (row.kind === 'refund') refunds += row.amountCents;
  }
  return Math.abs(payments) - Math.abs(refunds);
}

/** What was paid on an invoice and not released (payments only; reversals count against). */
async function paidOnInvoice(ctx: Ctx, invoiceId: string): Promise<number> {
  let payments = 0;
  for (const row of await repo.allocationsOf(ctx, { invoiceId })) {
    if (row.kind === 'payment') payments += row.amountCents;
  }
  return Math.abs(payments);
}

const SUMMARIES: Record<string, string> = {
  'invoice:payment': 'Zahlung einer Rechnung zugeordnet',
  'correction:refund': 'Erstattung an den Kunden einer Korrektur zugeordnet',
  'receipt:payment': 'Zahlung eines Belegs zugeordnet',
  'receipt:refund': 'Erstattung zu einem Beleg zugeordnet',
  'category:direct': 'Bewegung direkt auf eine Kategorie gebucht',
  'invoice:writeoff': 'Restbetrag einer Rechnung ausgebucht',
  'receipt:writeoff': 'Restbetrag eines Belegs ausgebucht',
  'invoice:discount': 'Skonto einer Rechnung gebucht',
  'category:depreciation': 'Abschreibung eines Anlageguts gebucht',
};

function summaryOf(row: repo.AllocationRow, isCorrection: boolean): string {
  const target = row.targetType === 'invoice' && isCorrection ? 'correction' : row.targetType;
  return SUMMARIES[`${target}:${row.kind}`] ?? 'Zuordnung gebucht';
}

async function emitCreated(
  ctx: Ctx,
  row: repo.AllocationRow,
  isCorrection: boolean,
  tenDay: boolean,
): Promise<void> {
  await ctx.emit(
    allocationEvents.AllocationCreated,
    {
      allocationId: row.id,
      transactionId: row.transactionId,
      targetType: row.targetType,
      targetId: targetIdOf(row),
      kind: row.kind,
      amountCents: row.amountCents,
      recognizedOn: row.recognizedOn,
      source: row.source,
      tenDayRule: tenDay,
    },
    { entity: { type: 'allocation', id: row.id }, summary: summaryOf(row, isCorrection) },
  );
}

/** The suggestion a person confirms with this allocation: open and about this bank line. */
async function lockSuggestion(
  ctx: Ctx,
  suggestionId: string | undefined,
  transactionId: string,
): Promise<repo.SuggestionRow | null> {
  if (suggestionId === undefined) return null;
  const suggestion = await repo.findSuggestion(ctx, suggestionId, { lock: true });
  if (!suggestion) throw notFound('Suggestion');
  if (suggestion.status !== 'open' || suggestion.subjectId !== transactionId) {
    throw suggestionNotOpen();
  }
  return suggestion;
}

/** After allocating on a line: the confirmed suggestion is accepted, a settled line's others expire. */
async function settleSuggestions(
  ctx: Ctx,
  line: Transaction,
  suggestion: repo.SuggestionRow | null,
  ruleId: string | null,
): Promise<void> {
  if (suggestion) await repo.decideSuggestion(ctx, suggestion.id, 'accepted');
  if (ruleId !== null) await repo.countRuleHit(ctx, ruleId);
  if (line.openCents === 0) await repo.expireSuggestionsOf(ctx, line.id);
}

// ── allocate on documents ───────────────────────────────────────────────────────────────────

interface CheckedTarget {
  readonly doc: TargetDocument;
  readonly kind: 'payment' | 'refund';
  readonly amountCents: number;
  readonly recognition: Recognition;
  /** R-BEL-05: the person confirmed the receipt in foreign currency as paid. */
  readonly paidInFull: boolean;
}

export interface AllocateOptions {
  readonly source?: AllocationSource;
}

/**
 * `POST /allocation/allocations` – a bank line settles one or several documents (ALC-03).
 * Every target becomes an allocation of its own, with its own event and audit entry.
 */
export async function allocate(
  ctx: Ctx,
  request: AllocateRequest,
  options: AllocateOptions = {},
): Promise<AllocationResult> {
  const line = await lockOpenLine(ctx, request.transactionId);
  const direction = directionOf(line);
  const total = request.targets.reduce((sum, target) => sum + target.amountCents, 0);
  if (total > line.openCents) throw exceedsTransaction(line.openCents);
  const suggestion = await lockSuggestion(ctx, request.suggestionId, line.id);

  // Check everything before anything is written; the documents are locked in ID order below.
  const ordered = [...request.targets].sort((a, b) => a.id.localeCompare(b.id));
  const checked: CheckedTarget[] = [];
  for (const target of ordered) {
    const doc = await loadTarget(ctx, target);
    if (!doc) throw notFound(target.type === 'invoice' ? 'Invoice' : 'Receipt');
    if (!doc.isOpenForMoney) throw targetNotOpen(doc.id);
    const kind = kindFor(doc, direction);
    if (kind === null) throw directionMismatch(doc.id);
    const paidInFull = target.paidInFull === true;
    if (paidInFull && (doc.type !== 'receipt' || doc.original === null || kind !== 'payment')) {
      // R-BEL-05: only a payment of a receipt in foreign currency may differ from its EUR amount.
      const index = request.targets.indexOf(target);
      throw invalidField(
        `targets.${String(index)}.paidInFull`,
        'Only for the payment of a receipt in foreign currency',
      );
    }
    if (kind === 'refund' && doc.type === 'receipt') {
      const paid = await paidOnReceipt(ctx, doc.id);
      if (target.amountCents > paid) throw refundExceedsPaid(paid);
    } else {
      if (doc.openCents === 0) throw targetNotOpen(doc.id);
      // A receipt in foreign currency confirmed as paid takes the EUR amount of the payment,
      // even above the estimate (R-BEL-05); everything else is capped at what is open.
      if (!paidInFull && target.amountCents > doc.openCents) {
        throw exceedsDocument(doc.id, doc.openCents);
      }
    }
    const recognition = recognitionFor(line.bookingDate, request, doc);
    await assertYearOpen(ctx, recognition.recognizedOn);
    checked.push({ doc, kind, amountCents: target.amountCents, recognition, paidInFull });
  }

  const source: AllocationSource = options.source ?? (suggestion ? 'suggestion' : 'manual');
  const sign = line.amountCents > 0 ? 1 : -1;
  const rows: repo.AllocationRow[] = [];
  for (const target of checked) {
    if (!target.paidInFull) {
      await applyEffect(ctx, target.doc, target.kind, target.amountCents, 'settle');
    }
    const row = await repo.insertAllocation(ctx, {
      transactionId: line.id,
      accountId: line.accountId,
      targetType: target.doc.type,
      invoiceId: target.doc.type === 'invoice' ? target.doc.id : null,
      receiptId: target.doc.type === 'receipt' ? target.doc.id : null,
      categoryId: null,
      amountCents: sign * target.amountCents,
      kind: target.kind,
      recognizedOn: target.recognition.recognizedOn,
      recognizedReason: target.recognition.reason,
      source,
      ruleId: null,
      suggestionId: source === 'suggestion' ? (suggestion?.id ?? null) : null,
      reversesAllocationId: null,
      note: request.note,
    });
    if (target.paidInFull) {
      // After the row: what is paid on it includes this payment.
      await receipts.settleForeignPayment(ctx, target.doc.id, {
        paidCents: await paidOnReceipt(ctx, target.doc.id),
        paidInFull: true,
      });
    }
    await emitCreated(ctx, row, target.doc.isCorrection, target.recognition.tenDayRule);
    rows.push(row);
  }

  const after = await banking.setAllocationState(ctx, line.id, line.openCents - total);
  await settleSuggestions(ctx, after, suggestion, null);
  return { allocations: rows.map((row) => toAllocation(row, null)), transaction: lineState(after) };
}

// ── direct booking ──────────────────────────────────────────────────────────────────────────

export interface DirectOptions {
  readonly source?: AllocationSource;
  readonly ruleId?: string;
}

/** `POST /allocation/allocations/direct` – a bank line booked on a category (R-ZUO-05, ALC-05). */
export async function bookDirect(
  ctx: Ctx,
  request: DirectBookingRequest,
  options: DirectOptions = {},
): Promise<AllocationResult> {
  const line = await lockOpenLine(ctx, request.transactionId);
  const amountCents = request.amountCents ?? line.openCents;
  if (amountCents > line.openCents) throw exceedsTransaction(line.openCents);
  const suggestion = await lockSuggestion(ctx, request.suggestionId, line.id);

  const category = await categories.getCategory(ctx, request.categoryId);
  if (!category) throw notFound('Category');
  if (!category.allowsDirect || category.archivedAt !== null) throw directNotAllowed();
  // A private deposit brings money in, a withdrawal takes it out (EÜR lines 106/107).
  const direction = directionOf(line);
  if (
    (category.direction === 'private_deposit' && direction !== 'in') ||
    (category.direction === 'private_withdrawal' && direction !== 'out')
  ) {
    throw directionMismatch(category.id);
  }
  // R-ZUO-03/R-EUR-11: money in on an expense category reduces the expense (a refund), money out
  // on an income category reduces the income – a person may book that. A rule applied without a
  // person does not: a refund on the wrong side lands on the wrong EÜR line.
  if (
    options.source === 'rule' &&
    ((category.direction === 'expense' && direction !== 'out') ||
      (category.direction === 'income' && direction !== 'in'))
  ) {
    throw directionMismatch(category.id);
  }
  const recognition = recognitionFor(line.bookingDate, request, null);
  await assertYearOpen(ctx, recognition.recognizedOn);

  const proposal = suggestion ? suggestionProposalSchema.safeParse(suggestion.proposal) : null;
  const proposedRule =
    proposal?.success && proposal.data.kind === 'direct' ? proposal.data.ruleId : null;
  const ruleId = options.ruleId ?? proposedRule;
  const source: AllocationSource = options.source ?? (suggestion ? 'suggestion' : 'manual');
  const row = await repo.insertAllocation(ctx, {
    transactionId: line.id,
    accountId: line.accountId,
    targetType: 'category',
    invoiceId: null,
    receiptId: null,
    categoryId: category.id,
    amountCents: (line.amountCents > 0 ? 1 : -1) * amountCents,
    kind: 'direct',
    recognizedOn: recognition.recognizedOn,
    recognizedReason: recognition.reason,
    source,
    ruleId: source === 'manual' ? null : ruleId,
    suggestionId: source === 'suggestion' ? (suggestion?.id ?? null) : null,
    reversesAllocationId: null,
    note: request.note,
  });
  await emitCreated(ctx, row, false, false);
  const after = await banking.setAllocationState(ctx, line.id, line.openCents - amountCents);
  await settleSuggestions(ctx, after, suggestion, source === 'manual' ? null : ruleId);
  return { allocations: [toAllocation(row, null)], transaction: lineState(after) };
}

// ── closing a rest without money ────────────────────────────────────────────────────────────

/**
 * `POST /allocation/allocations/close` – the rest of a document is closed without a bank line:
 * a small difference is written off (R-ZUO-04), an agreed discount is booked (R-ZUO-09). Neither
 * has an EÜR effect.
 */
export async function closeRest(ctx: Ctx, request: CloseRestRequest): Promise<AllocationResult> {
  const doc = await loadTarget(ctx, request.target);
  if (!doc) throw notFound(request.target.type === 'invoice' ? 'Invoice' : 'Receipt');
  if (doc.isCorrection) {
    throw invalidField('target.id', 'A correction is settled by its refund, not written off');
  }
  if (request.kind === 'discount' && doc.type !== 'invoice') {
    throw invalidField('kind', 'A discount closes an invoice only');
  }
  if (!doc.isOpenForMoney || doc.openCents === 0) throw targetNotOpen(doc.id);
  if (request.kind === 'discount') {
    // R-ZUO-09: a discount is what the customer kept back from a payment – there must be one
    // (not released), and the rest is small: at most MAX_DISCOUNT_BP of the gross amount.
    const limitCents = Number(
      divideRoundHalfUp(BigInt(doc.grossCents) * BigInt(MAX_DISCOUNT_BP), 10_000n),
    );
    if ((await paidOnInvoice(ctx, doc.id)) <= 0) {
      throw discountNotAllowed('no_payment', limitCents, doc.openCents);
    }
    if (doc.openCents > limitCents) {
      throw discountNotAllowed('above_limit', limitCents, doc.openCents);
    }
  }
  if (request.kind === 'writeoff') {
    // R-ZUO-04: the limit is a setting of the workspace (0 = writing off is switched off).
    const limitCents = await settings.getWriteoffLimitCents(ctx);
    if (doc.openCents > limitCents) throw writeoffLimit(limitCents, doc.openCents);
  }
  const on = request.on ?? ctx.clock.today();
  await assertYearOpen(ctx, on);

  const kind: AllocationKind = request.kind;
  await applyEffect(ctx, doc, request.kind, doc.openCents, 'settle');
  const row = await repo.insertAllocation(ctx, {
    transactionId: null,
    accountId: null,
    targetType: doc.type,
    invoiceId: doc.type === 'invoice' ? doc.id : null,
    receiptId: doc.type === 'receipt' ? doc.id : null,
    categoryId: null,
    amountCents: (doc.settledBy === 'in' ? 1 : -1) * doc.openCents,
    kind,
    recognizedOn: on,
    recognizedReason: null,
    source: 'manual',
    ruleId: null,
    suggestionId: null,
    reversesAllocationId: null,
    note: request.reason,
  });
  await emitCreated(ctx, row, false, false);
  return { allocations: [toAllocation(row, null)], transaction: null };
}

// ── depreciation (fixed assets) ──────────────────────────────────────────

export interface DepreciationInput {
  /** The expense category the depreciation is booked on (its EÜR position decides the line). */
  readonly categoryId: string;
  /** Signed like an expense: − a depreciation, + a correction of too much depreciation. */
  readonly amountCents: number;
  /** The dated booking day (R-AFA-02); its year must be open (R-ZUO-08). */
  readonly recognizedOn: string;
}

/**
 * Books a depreciation of a fixed asset (R-AFA-02): an allocation of kind `depreciation` on a
 * category, without a bank line – dated, immutable, released only by a counter-entry. It has no
 * money flow; the assets module brings it into the EÜR. Locked year → `ALLOCATION_PERIOD_LOCKED`.
 */
export async function bookDepreciation(ctx: Ctx, input: DepreciationInput): Promise<Allocation> {
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents === 0) {
    throw invalidField('amountCents', 'Expected a non-zero integer');
  }
  const category = await categories.getCategory(ctx, input.categoryId);
  if (!category) throw notFound('Category');
  if (category.direction !== 'expense') {
    throw invalidField('categoryId', 'Depreciation is booked on an expense category');
  }
  await assertYearOpen(ctx, input.recognizedOn);
  const row = await repo.insertAllocation(ctx, {
    transactionId: null,
    accountId: null,
    targetType: 'category',
    invoiceId: null,
    receiptId: null,
    categoryId: category.id,
    amountCents: input.amountCents,
    kind: 'depreciation',
    recognizedOn: input.recognizedOn,
    recognizedReason: null,
    source: 'manual',
    ruleId: null,
    suggestionId: null,
    reversesAllocationId: null,
    note: null,
  });
  await emitCreated(ctx, row, false, false);
  return toAllocation(row, null);
}

// ── releasing ───────────────────────────────────────────────────────────────────────────────

/**
 * `POST /allocation/allocations/:id/reverse` – releases an allocation by a counter-entry
 * (R-ZUO-06): the open amounts of bank line and document are restored exactly. Not in a locked
 * year (R-ZUO-08), not twice, not a counter-entry.
 */
export async function reverseAllocation(
  ctx: Ctx,
  id: string,
  request: ReverseAllocationRequest,
): Promise<AllocationResult> {
  const found = await repo.findAllocation(ctx, id);
  if (!found) throw notFound('Allocation');
  if (found.reversesAllocationId !== null) throw isReversal();
  // Lock order as everywhere: the bank line first; it also serializes two releases of the line.
  const line = found.transactionId ? await banking.lockTransaction(ctx, found.transactionId) : null;
  if (await repo.findReversalOf(ctx, id)) throw alreadyReversed();
  await assertYearOpen(ctx, found.recognizedOn);

  const cents = Math.abs(found.amountCents);
  // R-BEL-05: a receipt in foreign currency confirmed as paid is reopened from its payments.
  let foreignReopen: { receiptId: string; paidCents: number } | null = null;
  if (found.kind === 'payment' && found.receiptId !== null) {
    // A receipt keeps at least what was refunded on it.
    const paid = await paidOnReceipt(ctx, found.receiptId);
    if (paid - cents < 0) throw refundExceedsPaid(paid);
    const receipt = await receipts.getReceipt(ctx, found.receiptId);
    if (receipt?.exchangeRateSource === 'payment') {
      foreignReopen = { receiptId: found.receiptId, paidCents: paid - cents };
    }
  }
  if (foreignReopen) {
    await receipts.settleForeignPayment(ctx, foreignReopen.receiptId, {
      paidCents: foreignReopen.paidCents,
      paidInFull: false,
    });
  } else if (found.kind !== 'direct' && found.kind !== 'depreciation') {
    const type = found.invoiceId !== null ? 'invoice' : 'receipt';
    const targetId = found.invoiceId ?? found.receiptId ?? '';
    // A refund goes to a correction, everything else on an invoice to the invoice itself.
    const isCorrection = type === 'invoice' && found.kind === 'refund';
    await applyEffect(ctx, { type, id: targetId, isCorrection }, found.kind, cents, 'revert');
  }

  let row: repo.AllocationRow;
  try {
    row = await repo.insertAllocation(ctx, {
      transactionId: found.transactionId,
      accountId: found.accountId,
      targetType: found.targetType,
      invoiceId: found.invoiceId,
      receiptId: found.receiptId,
      categoryId: found.categoryId,
      amountCents: -found.amountCents,
      kind: found.kind,
      recognizedOn: found.recognizedOn,
      recognizedReason: found.recognizedReason,
      source: found.source,
      ruleId: found.ruleId,
      suggestionId: found.suggestionId,
      reversesAllocationId: found.id,
      note: request.reason,
    });
  } catch (error) {
    // Two releases of a write-off at the same moment: the unique index lets one through.
    if (isUniqueViolation(error)) throw alreadyReversed();
    throw error;
  }
  await ctx.emit(
    allocationEvents.AllocationReversed,
    {
      allocationId: row.id,
      transactionId: row.transactionId,
      targetType: row.targetType,
      targetId: targetIdOf(row),
      kind: row.kind,
      amountCents: row.amountCents,
      recognizedOn: row.recognizedOn,
      source: row.source,
      reversesAllocationId: found.id,
    },
    { entity: { type: 'allocation', id: found.id }, summary: 'Zuordnung gelöst' },
  );

  let transaction = null;
  if (line) {
    const after = await banking.setAllocationState(ctx, line.id, line.openCents + cents);
    transaction = lineState(after);
  }
  return {
    allocations: [toAllocation(found, row.id), toAllocation(row, null)],
    transaction,
  };
}
