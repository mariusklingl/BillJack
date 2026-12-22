// Suggestions (ALC-02, ALC-07, ALC-08): the capabilities `MatchSuggester` and `Categorizer`
// propose, this file stores their results in `suggestions`, applies rules with `autoApply`
// (only direct bookings, R-ZUO-05), confirms sure matches in bulk and serves the search of the
// workbench. Reading never writes: suggestions are computed by `refresh` (route, import handler).
import {
  allocationEvents,
  matchReasonSchema,
  ruleActionSchema,
  ruleConditionsSchema,
  suggestionProposalSchema,
  type Allocation,
  type candidateQuerySchema,
  type ConfirmSuggestionsResponse,
  type MatchCandidate,
  type RefreshSuggestionsResponse,
  type Suggestion,
  type Transaction,
} from '@billjack/contracts';
import {
  confidenceOf,
  matchingRules,
  normalizeText,
  ruleBasedCategorizer,
  ruleBasedMatchSuggester,
  scoreDocuments,
  tierOf,
  type Categorizer,
  type MatchLine,
  type MatchSuggester,
  type SuggestionInput,
  type SuggestionResult,
  type SuggestionRule,
} from '@billjack/domain';
import { z } from 'zod';
import { AppError, notFound, type Ctx } from '../../kernel/index.ts';
import * as banking from '../banking/public.ts';
import * as settings from '../settings/public.ts';
import * as contacts from '../contacts/public.ts';
import { allocate, bookDirect } from './allocate.ts';
import { asMatchDocument, loadTarget, openDocuments, type TargetDocument } from './documents.ts';
import * as repo from './repo.ts';

/** The capabilities in use. A later AI provider (7.1) is added here, behind its switch. */
export interface Capabilities {
  readonly matchers: readonly MatchSuggester[];
  readonly categorizers: readonly Categorizer[];
}

export const RULE_CAPABILITIES: Capabilities = {
  matchers: [ruleBasedMatchSuggester],
  categorizers: [ruleBasedCategorizer],
};

// ── shapes ──────────────────────────────────────────────────────────────────────────────────

const reasonsSchema = z.array(matchReasonSchema);

export function toSuggestion(row: repo.SuggestionRow): Suggestion {
  return {
    id: row.id,
    capability: row.capability,
    source: row.source,
    confidence: row.confidence,
    tier: tierOf(row.confidence),
    subjectType: 'transaction',
    subjectId: row.subjectId,
    proposal: suggestionProposalSchema.parse(row.proposal),
    reasons: reasonsSchema.parse(row.reason),
    bulkConfirmable: row.bulkConfirmable,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
  };
}

export function matchLineOf(line: Transaction): MatchLine {
  return {
    amountCents: line.amountCents,
    openCents: line.openCents,
    bookingDate: line.bookingDate,
    reference: line.reference,
    counterpartyName: line.counterpartyName,
    counterpartyIban: line.counterpartyIban,
    original: line.original
      ? { amountCents: line.original.amountCents, currency: line.original.currency }
      : null,
  };
}

/** The stored rules as the capabilities see them; a rule that no longer parses is left out. */
export function suggestionRulesOf(rows: readonly repo.RuleRow[]): SuggestionRule[] {
  return rows.flatMap((row) => {
    const conditions = ruleConditionsSchema.safeParse(row.conditions);
    const action = ruleActionSchema.safeParse(row.action);
    if (!conditions.success || !action.success) return [];
    return [
      { id: row.id, priority: row.priority, conditions: conditions.data, action: action.data },
    ];
  });
}

async function contactIdsOfIban(ctx: Ctx, iban: string | null): Promise<Set<string>> {
  if (iban === null) return new Set();
  return new Set((await contacts.findContactsByIban(ctx, iban)).map((contact) => contact.id));
}

interface MatchData {
  readonly documents: readonly TargetDocument[];
  readonly rules: readonly SuggestionRule[];
  readonly autoRules: ReadonlySet<string>;
  /** R-ZUO-04: how far a payment may miss the open amount and still count as a match. */
  readonly toleranceCents: number;
}

async function loadMatchData(ctx: Ctx): Promise<MatchData> {
  const ruleRows = await repo.listRules(ctx, { activeOnly: true });
  return {
    documents: await openDocuments(ctx),
    rules: suggestionRulesOf(ruleRows),
    autoRules: new Set(ruleRows.filter((row) => row.autoApply).map((row) => row.id)),
    // The same limit `closeRest` enforces: what cannot be written off is no near match either.
    toleranceCents: await settings.getWriteoffLimitCents(ctx),
  };
}

async function inputFor(ctx: Ctx, line: Transaction, data: MatchData): Promise<SuggestionInput> {
  return {
    line: matchLineOf(line),
    documents: data.documents.map(asMatchDocument),
    rules: data.rules,
    contactIdsOfIban: await contactIdsOfIban(ctx, line.counterpartyIban),
    toleranceCents: data.toleranceCents,
  };
}

// ── reading ─────────────────────────────────────────────────────────────────────────────────

/** `GET /allocation/transactions/:id/suggestions` – the open suggestions of a bank line. */
export async function listSuggestions(ctx: Ctx, transactionId: string): Promise<Suggestion[]> {
  const line = await banking.getTransaction(ctx, transactionId);
  if (!line) throw notFound('Transaction');
  return (await repo.openSuggestionsOf(ctx, transactionId)).map(toSuggestion);
}

/**
 * `GET /allocation/candidates` – every document the bank line can settle, scored, best first,
 * weak ones included (the search of the workbench). Reads only.
 */
export async function searchCandidates(
  ctx: Ctx,
  query: z.infer<typeof candidateQuerySchema>,
): Promise<MatchCandidate[]> {
  const line = await banking.getTransaction(ctx, query.transactionId);
  if (!line) throw notFound('Transaction');
  const data = await loadMatchData(ctx);
  const input = await inputFor(ctx, line, data);
  const words = normalizeText(query.q)
    .split(' ')
    .filter((word) => word !== '');
  return scoreDocuments(input)
    .filter(({ document }) => {
      if (words.length === 0) return true;
      const text = normalizeText(`${document.number ?? ''} ${document.counterpartyName ?? ''}`);
      return words.every((word) => text.includes(word));
    })
    .slice(0, query.limit)
    .map(({ document, score }) => ({
      type: document.type,
      id: document.id,
      isCorrection: document.isCorrection,
      number: document.number,
      contactId: document.contactId,
      counterpartyName: document.counterpartyName,
      documentDate: document.documentDate,
      dueDate: document.dueDate,
      grossCents: document.grossCents,
      openCents: document.openCents,
      original: document.original,
      kind: document.kind,
      confidence: confidenceOf(score.points),
      tier: tierOf(score.points),
      reasons: score.reasons,
    }));
}

// ── computing ───────────────────────────────────────────────────────────────────────────────

/** Stores the results of one bank line: re-scores what is still proposed, expires the rest. */
async function storeResults(
  ctx: Ctx,
  transactionId: string,
  results: readonly SuggestionResult[],
): Promise<number> {
  const existing = new Map(
    (await repo.openSuggestionsOf(ctx, transactionId)).map((row) => [
      `${row.capability}|${row.proposalKey}`,
      row,
    ]),
  );
  for (const result of results) {
    const key = `${result.capability}|${result.proposalKey}`;
    const row = existing.get(key);
    existing.delete(key);
    if (row && JSON.stringify(row.proposal) === JSON.stringify(result.proposal)) {
      await repo.rescoreSuggestion(ctx, row.id, {
        confidence: result.confidence,
        reason: result.reasons,
        bulkConfirmable: result.bulkConfirmable,
      });
      continue;
    }
    // Same documents, other amounts: the old proposal is outdated.
    if (row) await repo.decideSuggestion(ctx, row.id, 'expired');
    await repo.insertSuggestion(ctx, {
      capability: result.capability,
      source: result.source,
      confidence: result.confidence,
      subjectId: transactionId,
      proposal: result.proposal,
      proposalKey: result.proposalKey,
      reason: result.reasons,
      bulkConfirmable: result.bulkConfirmable,
    });
  }
  for (const row of existing.values()) await repo.decideSuggestion(ctx, row.id, 'expired');
  return results.length;
}

/**
 * The first rule with `autoApply` that holds books the whole open amount on its category
 * (R-ZUO-05). A rule whose category no longer allows it, or a locked year, books nothing – the
 * line keeps its suggestions instead. Returns whether it booked.
 */
async function autoApply(ctx: Ctx, line: Transaction, data: MatchData): Promise<boolean> {
  const rule = matchingRules(matchLineOf(line), data.rules).find(
    (candidate) => data.autoRules.has(candidate.id) && candidate.action.kind === 'direct',
  );
  if (!rule || rule.action.kind !== 'direct') return false;
  try {
    await bookDirect(
      ctx,
      {
        transactionId: line.id,
        categoryId: rule.action.categoryId,
        applyTenDayRule: false,
        note: null,
      },
      { source: 'rule', ruleId: rule.id },
    );
    return true;
  } catch (error) {
    // Expected refusals leave the line for a person; anything else is a real error.
    if (error instanceof AppError && error.status < 500 && error.status !== 400) return false;
    throw error;
  }
}

/**
 * `POST /allocation/suggestions/refresh` and the import handler: recompute the suggestions of
 * open bank lines with every capability, apply rules with `autoApply`. One event with counts.
 */
export async function refreshSuggestions(
  ctx: Ctx,
  transactionIds: readonly string[] | undefined,
  capabilities: Capabilities = RULE_CAPABILITIES,
): Promise<RefreshSuggestionsResponse> {
  const lines: Transaction[] = [];
  if (transactionIds === undefined) {
    lines.push(...(await banking.listOpenTransactions(ctx, { limit: 500 })));
  } else {
    for (const id of transactionIds) {
      const line = await banking.getTransaction(ctx, id);
      if (!line) throw notFound('Transaction');
      lines.push(line);
    }
  }
  const data = await loadMatchData(ctx);
  let stored = 0;
  let autoApplied = 0;
  for (const line of lines) {
    if (line.state === 'ignored' || line.openCents === 0) {
      await repo.expireSuggestionsOf(ctx, line.id);
      continue;
    }
    if (await autoApply(ctx, line, data)) {
      autoApplied += 1;
      continue;
    }
    const input = await inputFor(ctx, line, data);
    const results: SuggestionResult[] = [];
    for (const matcher of capabilities.matchers) results.push(...(await matcher.suggest(input)));
    for (const categorizer of capabilities.categorizers) {
      results.push(...(await categorizer.categorize(input)));
    }
    stored += await storeResults(ctx, line.id, results);
  }
  const counts = { transactions: lines.length, suggestions: stored, autoApplied };
  if (lines.length > 0) {
    await ctx.emit(allocationEvents.SuggestionsRefreshed, counts, {
      entity: { type: 'workspace', id: ctx.workspaceId },
      summary: 'Zuordnungsvorschläge berechnet',
    });
  }
  return counts;
}

// ── deciding ────────────────────────────────────────────────────────────────────────────────

/** `POST /allocation/suggestions/:id/reject` – a person turns a suggestion down. */
export async function rejectSuggestion(ctx: Ctx, id: string): Promise<Suggestion> {
  const row = await repo.findSuggestion(ctx, id, { lock: true });
  if (!row) throw notFound('Suggestion');
  if (row.status !== 'open') {
    throw new AppError(409, 'ALLOCATION_SUGGESTION_NOT_OPEN', 'The suggestion is decided');
  }
  await repo.decideSuggestion(ctx, id, 'rejected');
  await ctx.emit(
    allocationEvents.SuggestionDecided,
    { suggestionId: id, status: 'rejected' },
    { entity: { type: 'suggestion', id }, summary: 'Zuordnungsvorschlag abgelehnt' },
  );
  const after = await repo.findSuggestion(ctx, id);
  if (!after) throw notFound('Suggestion');
  return toSuggestion(after);
}

type Skip = ConfirmSuggestionsResponse['skipped'][number];

/**
 * `POST /allocation/suggestions/confirm` – "automatically allocate" (ALC-07): only sure matches
 * with the exact amount and exactly one document number in the reference. Each confirmation is
 * an allocation of its own (own event, own audit entry). What changed since the suggestion was
 * made is left out with a reason, never allocated differently.
 */
export async function confirmSuggestions(
  ctx: Ctx,
  suggestionIds: readonly string[],
): Promise<ConfirmSuggestionsResponse> {
  const allocations: Allocation[] = [];
  const skipped: Skip[] = [];
  // Bank lines in ascending order, so two bulk confirmations never lock against each other.
  const found: {
    row: repo.SuggestionRow;
    targets: { type: 'invoice' | 'receipt'; id: string; amountCents: number }[];
  }[] = [];
  for (const id of new Set(suggestionIds)) {
    const row = await repo.findSuggestion(ctx, id);
    if (!row) {
      skipped.push({ suggestionId: id, reason: 'not_found' });
      continue;
    }
    if (row.status !== 'open') {
      skipped.push({ suggestionId: id, reason: 'not_open' });
      continue;
    }
    const proposal = suggestionProposalSchema.parse(row.proposal);
    if (!row.bulkConfirmable || proposal.kind !== 'match') {
      skipped.push({ suggestionId: id, reason: 'not_bulk_confirmable' });
      continue;
    }
    found.push({ row, targets: proposal.targets });
  }
  found.sort(
    (a, b) => a.row.subjectId.localeCompare(b.row.subjectId) || a.row.id.localeCompare(b.row.id),
  );

  for (const { row, targets } of found) {
    const line = await banking.lockTransaction(ctx, row.subjectId);
    const total = targets.reduce((sum, target) => sum + target.amountCents, 0);
    if (!line || line.state === 'ignored' || line.openCents !== total) {
      skipped.push({ suggestionId: row.id, reason: 'transaction_changed' });
      continue;
    }
    let unchanged = true;
    for (const target of targets) {
      const doc = await loadTarget(ctx, target);
      if (!doc?.isOpenForMoney || doc.openCents !== target.amountCents) unchanged = false;
    }
    if (!unchanged) {
      skipped.push({ suggestionId: row.id, reason: 'document_changed' });
      continue;
    }
    if (await repo.isYearLocked(ctx, Number(line.bookingDate.slice(0, 4)))) {
      skipped.push({ suggestionId: row.id, reason: 'period_locked' });
      continue;
    }
    try {
      const result = await allocate(ctx, {
        transactionId: row.subjectId,
        targets,
        suggestionId: row.id,
        applyTenDayRule: true,
        note: null,
      });
      allocations.push(...result.allocations);
    } catch (error) {
      // The ten-day rule moved the day into a locked year: refused before anything was written.
      if (error instanceof AppError && error.code === 'ALLOCATION_PERIOD_LOCKED') {
        skipped.push({ suggestionId: row.id, reason: 'period_locked' });
        continue;
      }
      throw error;
    }
  }
  return { allocations, skipped };
}
