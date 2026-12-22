import type { RuleConditions } from '@billjack/contracts';
import { describe, expect, it } from 'vitest';
import { findCombinations } from './combinations.ts';
import { ruleMatches } from './rules.ts';
import { scoreDocument, tierOf, type MatchDocument, type MatchLine } from './score.ts';
import {
  matchContextOf,
  ruleBasedCategorizer,
  ruleBasedMatchSuggester,
  scoreDocuments,
  type SuggestionInput,
} from './suggest.ts';

// Invented data only. The example IBAN is the published sample of the standard.
const IBAN = 'DE89370400440532013000';

const line = (overrides: Partial<MatchLine> = {}): MatchLine => ({
  amountCents: 39_99,
  openCents: 39_99,
  bookingDate: '2027-06-10',
  reference: null,
  counterpartyName: 'Tischlerei Holzwerk GmbH',
  counterpartyIban: IBAN,
  original: null,
  ...overrides,
});

let counter = 0;
const invoice = (overrides: Partial<MatchDocument> = {}): MatchDocument => {
  counter += 1;
  return {
    type: 'invoice',
    id: `00000000-0000-7000-8000-${String(counter).padStart(12, '0')}`,
    isCorrection: false,
    number: `RE-${String(670 + counter)}`,
    contactId: 'contact-holzwerk',
    counterpartyName: 'Tischlerei Holzwerk GmbH',
    documentDate: '2027-06-01',
    dueDate: '2027-06-15',
    grossCents: 39_99,
    openCents: 39_99,
    original: null,
    settledBy: 'in',
    kind: 'payment',
    ...overrides,
  };
};

const input = (overrides: Partial<SuggestionInput> = {}): SuggestionInput => ({
  line: line(),
  documents: [],
  rules: [],
  contactIdsOfIban: new Set(),
  toleranceCents: 100,
  ...overrides,
});

describe('ALC-02: scoring by the table of the business rules', () => {
  it('number in the reference and exact amount make a sure match (50 + 30 + name 10 + date 10)', () => {
    const doc = invoice({ number: 'RE-675' });
    const subject = input({ line: line({ reference: 'Re- 675' }), documents: [doc] });
    const score = scoreDocument(subject.line, doc, matchContextOf(subject));
    expect(score.reasons.map((reason) => reason.code)).toEqual([
      'number_in_reference',
      'amount_exact',
      'name_similar',
      'date_close',
    ]);
    expect(score.points).toBe(100);
    expect(tierOf(score.points)).toBe('sure');
  });

  it('R-ZUO-04: 39,90 € on 39,99 € is "likely" through the tolerance', async () => {
    const doc = invoice({ number: 'RE-681' });
    const results = await ruleBasedMatchSuggester.suggest(
      input({
        line: line({
          amountCents: 39_90,
          openCents: 39_90,
          reference: 'RE.681',
          counterpartyName: null,
        }),
        documents: [doc],
      }),
    );
    expect(results).toHaveLength(1);
    const [result] = results;
    expect(result?.tier).toBe('likely');
    expect(result?.reasons.map((reason) => reason.code)).toEqual([
      'number_in_reference',
      'amount_within_tolerance',
      'date_close',
    ]);
    // The proposal takes what the line brings; the rest is written off afterwards.
    expect(result?.proposal).toEqual({
      kind: 'match',
      targets: [{ type: 'invoice', id: doc.id, amountCents: 39_90 }],
    });
    expect(result?.bulkConfirmable).toBe(false);
  });

  it('IBAN of the contact and the foreign amount of a card payment count', () => {
    const receipt = invoice({
      type: 'receipt',
      number: null,
      counterpartyName: 'Cloudhost Inc.',
      contactId: 'contact-cloudhost',
      openCents: 18_42,
      original: { amountCents: 20_00, currency: 'USD' },
      settledBy: 'out',
    });
    const card = line({
      amountCents: -18_51,
      openCents: 18_51,
      counterpartyName: 'CLOUDHOST INC',
      counterpartyIban: null,
      original: { amountCents: 20_00, currency: 'USD' },
    });
    const subject = input({ line: card, documents: [receipt] });
    const codes = scoreDocument(card, receipt, matchContextOf(subject)).reasons.map((r) => r.code);
    expect(codes).toEqual([
      'amount_within_tolerance',
      'name_similar',
      'original_amount_matches',
      'date_close',
    ]);

    const byIban = input({
      documents: [invoice()],
      contactIdsOfIban: new Set(['contact-holzwerk']),
    });
    const [first] = byIban.documents;
    if (!first) throw new Error('no document');
    expect(
      scoreDocument(byIban.line, first, matchContextOf(byIban)).reasons.map((r) => r.code),
    ).toContain('iban_matches_contact');
  });

  it('only documents the direction of the money settles are looked at (R-ZUO-03)', () => {
    const expense = invoice({ type: 'receipt', settledBy: 'out' });
    const ranked = scoreDocuments(input({ documents: [expense, invoice()] }));
    expect(ranked.map((entry) => entry.document.type)).toEqual(['invoice']);
  });
});

describe('ALC-07: sure matches confirmed at once', () => {
  it('needs the exact amount and exactly one number in the reference', async () => {
    const doc = invoice({ number: 'RE-700' });
    const [sure] = await ruleBasedMatchSuggester.suggest(
      input({ line: line({ reference: 'RE 700' }), documents: [doc] }),
    );
    expect(sure?.bulkConfirmable).toBe(true);

    const other = invoice({
      number: 'RE-701',
      contactId: 'contact-other',
      counterpartyName: 'Andere GmbH',
    });
    const both = await ruleBasedMatchSuggester.suggest(
      input({ line: line({ reference: 'RE 700 und RE 701' }), documents: [doc, other] }),
    );
    expect(both.every((result) => !result.bulkConfirmable)).toBe(true);
  });
});

describe('ALC-03: several documents = one amount', () => {
  it('79,98 € proposes the two open invoices of 39,99 € of the same contact', async () => {
    const a = invoice({ dueDate: '2027-05-01' });
    const b = invoice({ dueDate: '2027-06-01' });
    const foreign = invoice({ contactId: 'contact-other', counterpartyName: 'Andere GmbH' });
    const results = await ruleBasedMatchSuggester.suggest(
      input({
        line: line({ amountCents: 79_98, openCents: 79_98 }),
        documents: [foreign, b, a],
        contactIdsOfIban: new Set(['contact-holzwerk']),
      }),
    );
    const combination = results.find(
      (result) => result.proposal.kind === 'match' && result.proposal.targets.length === 2,
    );
    expect(combination?.proposal).toEqual({
      kind: 'match',
      targets: [
        { type: 'invoice', id: a.id, amountCents: 39_99 },
        { type: 'invoice', id: b.id, amountCents: 39_99 },
      ],
    });
    expect(combination?.reasons.map((reason) => reason.code)).toEqual([
      'combination_sum',
      'iban_matches_contact',
      'name_similar',
    ]);
    expect(combination?.tier).toBe('likely');
  });

  it('finds the smallest combination per party and never mixes parties', () => {
    const docs = [
      { id: 'a', openCents: 10_00, partyKey: 'x' },
      { id: 'b', openCents: 20_00, partyKey: 'x' },
      { id: 'c', openCents: 30_00, partyKey: 'x' },
      { id: 'd', openCents: 30_00, partyKey: 'y' },
      { id: 'e', openCents: 30_00, partyKey: null },
    ];
    expect(findCombinations(30_00, docs)).toEqual([['a', 'b']]);
    expect(findCombinations(60_00, docs)).toEqual([['a', 'b', 'c']]);
    expect(findCombinations(60_00, docs, { maxSize: 2 })).toEqual([]);
    expect(findCombinations(0, docs)).toEqual([]);
  });
});

describe('ALC-08: rules', () => {
  const ownIban: RuleConditions = {
    all: [
      { field: 'counterparty_iban', op: 'is', value: IBAN },
      { field: 'direction', op: 'is', value: 'in' },
    ],
  };

  it('match by fixed operators only', () => {
    expect(ruleMatches(ownIban, line())).toBe(true);
    expect(ruleMatches(ownIban, line({ amountCents: -10_00 }))).toBe(false);
    expect(ruleMatches(ownIban, line({ counterpartyIban: null }))).toBe(false);
    const text: RuleConditions = {
      all: [
        { field: 'reference', op: 'contains', value: 'privat einlage' },
        { field: 'counterparty_name', op: 'starts_with', value: 'tischlerei' },
        { field: 'amount', op: 'between', minCents: 10_00, maxCents: 50_00 },
      ],
    };
    expect(ruleMatches(text, line({ reference: 'Privat-Einlage Juni' }))).toBe(true);
    expect(ruleMatches(text, line({ reference: 'Privat-Einlage Juni', amountCents: 60_00 }))).toBe(
      false,
    );
    // A "pattern" of the user is a literal text.
    expect(
      ruleMatches(
        { all: [{ field: 'reference', op: 'contains', value: '.*' }] },
        line({ reference: 'abc' }),
      ),
    ).toBe(false);
  });

  it('a direct rule becomes a category suggestion; a contact rule adds 40 points', async () => {
    const rules = [
      {
        id: 'rule-private',
        priority: 10,
        conditions: ownIban,
        action: { kind: 'direct' as const, categoryId: 'cat-deposit' },
      },
      {
        id: 'rule-contact',
        priority: 20,
        conditions: ownIban,
        action: { kind: 'contact' as const, contactId: 'contact-holzwerk' },
      },
    ];
    const categories = await ruleBasedCategorizer.categorize(input({ rules }));
    expect(categories).toEqual([
      expect.objectContaining({
        capability: 'categorize',
        source: 'rule',
        proposal: { kind: 'direct', categoryId: 'cat-deposit', ruleId: 'rule-private' },
        proposalKey: 'd:cat-deposit',
        confidence: 40,
        tier: 'likely',
      }),
    ]);
    const doc = invoice({
      number: null,
      documentDate: null,
      counterpartyName: null,
      openCents: 1_00,
    });
    const subject = input({ rules, documents: [doc] });
    expect(scoreDocument(subject.line, doc, matchContextOf(subject)).reasons).toEqual([
      { code: 'rule_matches', points: 40 },
    ]);
  });
});
