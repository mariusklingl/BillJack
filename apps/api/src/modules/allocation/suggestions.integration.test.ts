// Suggestions, bulk confirmation, the search of the workbench, rules and work lists
// (ALC-02, ALC-07, ALC-08, ALC-09). Real PostgreSQL; invented data only.
import {
  allocationResultSchema,
  allocationRuleSchema,
  candidateListResponseSchema,
  confirmSuggestionsResponseSchema,
  refreshSuggestionsResponseSchema,
  ruleDraftResponseSchema,
  ruleListResponseSchema,
  suggestionListResponseSchema,
  suggestionSchema,
  unallocatedTransactionsResponseSchema,
  unpaidReceiptsResponseSchema,
  type Suggestion,
} from '@billjack/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditOf,
  categoryId,
  createCustomer,
  createLine,
  errorOf,
  eventsOf,
  finalizedInvoice,
  finalizedReceipt,
  getInvoice,
  getTransaction,
  readJson,
  setUpCompany,
  startAllocationBed,
  type AllocationBed,
} from './testing.ts';

const PRIVATE_IBAN = 'DE98990123453000000003';

let t: AllocationBed;

beforeAll(async () => {
  t = await startAllocationBed();
  await setUpCompany(t, t.bed.workspaces.a);
});

afterAll(async () => {
  await t.bed.close();
});

const refresh = async (transactionIds?: string[]) =>
  refreshSuggestionsResponseSchema.parse(
    await readJson(
      await t.call('POST', '/suggestions/refresh', {
        session: t.sessions.member,
        body: transactionIds ? { transactionIds } : {},
      }),
      200,
    ),
  );

const suggestionsOf = async (transactionId: string): Promise<Suggestion[]> =>
  suggestionListResponseSchema.parse(
    await readJson(
      await t.call('GET', `/transactions/${transactionId}/suggestions`, {
        session: t.sessions.readonly,
      }),
      200,
    ),
  ).items;

const targetIds = (suggestion: Suggestion | undefined): string[] =>
  suggestion?.proposal.kind === 'match'
    ? suggestion.proposal.targets.map((target) => target.id).sort()
    : [];

const digitsOf = (number: string | null): string => (number ?? '').replace(/\D/g, '');

describe('matching suggestions (ALC-02)', () => {
  it('ALC-02 / ALC-07 every spelling of the number finds its invoice; sure ones are confirmed in bulk', async () => {
    const customer = await createCustomer(t, t.bed.workspaces.a, { name: 'Werkstatt Ostwind' });
    const spellings = [
      (digits: string) => `Re- ${digits}`,
      (digits: string) => `RE ${digits}`,
      (digits: string) => `RE -${digits}`,
      (digits: string) => `RE.${digits}`,
    ];
    const pairs = [];
    for (const spell of spellings) {
      const invoice = await finalizedInvoice(t, customer, 12000 + pairs.length);
      const line = await createLine(t, {
        amountCents: 12000 + pairs.length,
        reference: `Zahlung ${spell(digitsOf(invoice.number))} vielen Dank`,
        counterpartyName: 'Werkstatt Ostwind',
      });
      pairs.push({ invoice, line });
    }

    const counts = await refresh(pairs.map((pair) => pair.line.id));
    expect(counts.transactions).toBe(4);

    const sure: string[] = [];
    for (const { invoice, line } of pairs) {
      const [best] = await suggestionsOf(line.id);
      expect(targetIds(best), invoice.number ?? '').toEqual([invoice.id]);
      expect(best?.tier).toBe('sure');
      expect(best?.bulkConfirmable).toBe(true);
      expect(best?.reasons.map((reason) => reason.code)).toEqual(
        expect.arrayContaining(['number_in_reference', 'amount_exact']),
      );
      sure.push(best?.id ?? '');
    }

    const confirmed = confirmSuggestionsResponseSchema.parse(
      await readJson(
        await t.call('POST', '/suggestions/confirm', {
          session: t.sessions.owner,
          body: { suggestionIds: sure },
        }),
        200,
      ),
    );
    expect(confirmed.skipped).toEqual([]);
    expect(confirmed.allocations).toHaveLength(4);
    for (const allocation of confirmed.allocations) {
      expect(allocation.source).toBe('suggestion');
      expect(await eventsOf(t, allocation.id, 'allocation.created')).toHaveLength(1);
      expect(await auditOf(t, 'allocation', allocation.id)).toHaveLength(1);
    }
    for (const { invoice, line } of pairs) {
      expect((await getInvoice(t, invoice.id)).status).toBe('paid');
      expect((await getTransaction(t, line.id)).state).toBe('allocated');
    }

    // Confirmed once: a second confirmation skips them.
    const again = confirmSuggestionsResponseSchema.parse(
      await readJson(
        await t.call('POST', '/suggestions/confirm', {
          session: t.sessions.owner,
          body: { suggestionIds: sure },
        }),
        200,
      ),
    );
    expect(again.allocations).toEqual([]);
    expect(again.skipped.map((skip) => skip.reason)).toEqual([
      'not_open',
      'not_open',
      'not_open',
      'not_open',
    ]);
  });

  it('R-ZUO-04 39,90 on an invoice of 39,99 is "likely"; the rest is written off', async () => {
    const customer = await createCustomer(t, t.bed.workspaces.a, { name: 'Atelier Seeblick' });
    const invoice = await finalizedInvoice(t, customer, 3999);
    const line = await createLine(t, {
      amountCents: 3990,
      reference: `${invoice.number ?? ''} abzgl. Gebuehr`,
      counterpartyName: 'Atelier Seeblick',
    });

    await refresh([line.id]);
    const [best] = await suggestionsOf(line.id);
    expect(targetIds(best)).toEqual([invoice.id]);
    expect(best?.tier).toBe('likely');
    expect(best?.bulkConfirmable).toBe(false);
    expect(best?.reasons.map((reason) => reason.code)).toContain('amount_within_tolerance');

    // Not in bulk …
    const bulk = confirmSuggestionsResponseSchema.parse(
      await readJson(
        await t.call('POST', '/suggestions/confirm', {
          session: t.sessions.owner,
          body: { suggestionIds: [best?.id ?? ''] },
        }),
        200,
      ),
    );
    expect(bulk.skipped).toEqual([{ suggestionId: best?.id, reason: 'not_bulk_confirmable' }]);

    // … but a person accepts it and writes the 9 cents off.
    const accepted = allocationResultSchema.parse(
      await readJson(
        await t.call('POST', '/allocations', {
          session: t.sessions.owner,
          body: {
            transactionId: line.id,
            suggestionId: best?.id,
            targets: [{ type: 'invoice', id: invoice.id, amountCents: 3990 }],
          },
        }),
        201,
      ),
    );
    expect(accepted.allocations[0]).toMatchObject({ source: 'suggestion', suggestionId: best?.id });
    expect(await suggestionsOf(line.id)).toEqual([]);
    await readJson(
      await t.call('POST', '/allocations/close', {
        session: t.sessions.owner,
        body: { target: { type: 'invoice', id: invoice.id }, kind: 'writeoff', reason: 'Gebühr' },
      }),
      201,
    );
    expect(await getInvoice(t, invoice.id)).toMatchObject({ openCents: 0, status: 'paid' });
  });

  it('ALC-02 a USD card payment finds the USD receipt by its original amount', async () => {
    const receipt = await finalizedReceipt(t, {
      counterpartyName: 'Muster Cloud Inc.',
      receiptDate: '2027-03-04',
      original: { amountCents: 5400, currency: 'USD' },
      items: [{ categoryKey: 'software_subscriptions', amountCents: 4990 }],
    });
    const line = await createLine(t, {
      amountCents: -5012,
      bookingDate: '2027-03-06',
      counterpartyName: 'MUSTER CLOUD',
      reference: 'Kartenzahlung',
      original: { amountCents: 5400, currency: 'USD' },
    });

    await refresh([line.id]);
    const suggestions = await suggestionsOf(line.id);
    const match = suggestions.find((suggestion) => targetIds(suggestion).includes(receipt.id));
    expect(match).toBeDefined();
    expect(match?.reasons.map((reason) => reason.code)).toContain('original_amount_matches');
    expect(match?.tier).not.toBe('weak');
    expect(match?.proposal).toEqual({
      kind: 'match',
      targets: [{ type: 'receipt', id: receipt.id, amountCents: 4990 }],
    });
  });

  it('ALC-03 79,98 € proposes the two open invoices of 39,99 € together', async () => {
    const iban = 'DE71990123453000000004';
    const customer = await createCustomer(t, t.bed.workspaces.a, {
      name: 'Kanzlei Leuchtturm',
      iban,
    });
    const first = await finalizedInvoice(t, customer, 3999);
    const second = await finalizedInvoice(t, customer, 3999);
    const line = await createLine(t, {
      amountCents: 7998,
      counterpartyName: 'Kanzlei Leuchtturm',
      counterpartyIban: iban,
      reference: 'Sammelzahlung',
    });

    await refresh([line.id]);
    const suggestions = await suggestionsOf(line.id);
    const combined = suggestions.find((suggestion) => targetIds(suggestion).length === 2);
    expect(targetIds(combined)).toEqual([first.id, second.id].sort());
    expect(combined?.reasons.map((reason) => reason.code)).toEqual(
      expect.arrayContaining(['combination_sum', 'iban_matches_contact']),
    );
    expect(combined?.bulkConfirmable).toBe(false);
  });

  it('a person can reject a suggestion – once', async () => {
    const customer = await createCustomer(t, t.bed.workspaces.a, { name: 'Gärtnerei Morgentau' });
    const invoice = await finalizedInvoice(t, customer, 6100);
    const line = await createLine(t, {
      amountCents: 6100,
      reference: invoice.number,
      counterpartyName: 'Gärtnerei Morgentau',
    });
    await refresh([line.id]);
    const [best] = await suggestionsOf(line.id);

    const rejected = suggestionSchema.parse(
      await readJson(
        await t.call('POST', `/suggestions/${best?.id ?? ''}/reject`, {
          session: t.sessions.member,
        }),
        200,
      ),
    );
    expect(rejected.status).toBe('rejected');
    expect(await eventsOf(t, best?.id ?? '', 'allocation.suggestion_decided')).toHaveLength(1);

    const again = await t.call('POST', `/suggestions/${best?.id ?? ''}/reject`, {
      session: t.sessions.member,
    });
    expect(again.status).toBe(409);
    expect((await errorOf(again)).code).toBe('ALLOCATION_SUGGESTION_NOT_OPEN');

    // Rejected suggestions cannot be used to allocate.
    const used = await t.call('POST', '/allocations', {
      session: t.sessions.owner,
      body: {
        transactionId: line.id,
        suggestionId: best?.id,
        targets: [{ type: 'invoice', id: invoice.id, amountCents: 6100 }],
      },
    });
    expect(used.status).toBe(409);
    expect((await errorOf(used)).code).toBe('ALLOCATION_SUGGESTION_NOT_OPEN');
  });

  it('the search of the workbench scores every document and filters by text', async () => {
    const customer = await createCustomer(t, t.bed.workspaces.a, { name: 'Bäckerei Sonnenkorn' });
    const invoice = await finalizedInvoice(t, customer, 2750);
    const line = await createLine(t, {
      amountCents: 2750,
      counterpartyName: 'Baeckerei Sonnenkorn',
    });

    const all = candidateListResponseSchema.parse(
      await readJson(
        await t.call('GET', `/candidates?transactionId=${line.id}`, {
          session: t.sessions.readonly,
        }),
        200,
      ),
    );
    expect(all.items.map((candidate) => candidate.id)).toContain(invoice.id);
    expect(
      all.items.every((candidate) => candidate.type === 'invoice' || candidate.type === 'receipt'),
    ).toBe(true);

    const filtered = candidateListResponseSchema.parse(
      await readJson(
        await t.call(
          'GET',
          `/candidates?transactionId=${line.id}&q=${encodeURIComponent(invoice.number ?? '')}`,
          {
            session: t.sessions.readonly,
          },
        ),
        200,
      ),
    );
    expect(filtered.items.map((candidate) => candidate.id)).toEqual([invoice.id]);
    expect(filtered.items[0]?.reasons.map((reason) => reason.code)).toContain('amount_exact');
  });

  it('GET never computes: a fresh line has no suggestions until refreshed', async () => {
    const line = await createLine(t, { amountCents: 777 });
    expect(await suggestionsOf(line.id)).toEqual([]);
  });
});

describe('rules (ALC-08)', () => {
  const createRule = (body: unknown, session = t.sessions.owner) =>
    t.call('POST', '/rules', { session, body });

  it('R-ZUO-05 a private deposit from the own private account is booked by an auto rule', async () => {
    const category = await categoryId(t, 'private_deposit');
    const rule = allocationRuleSchema.parse(
      await readJson(
        await createRule({
          name: 'Einlage vom Privatkonto',
          conditions: {
            all: [
              { field: 'counterparty_iban', op: 'is', value: 'DE98 9901 2345 3000 0000 03' },
              { field: 'direction', op: 'is', value: 'in' },
            ],
          },
          action: { kind: 'direct', categoryId: category },
          autoApply: true,
        }),
        201,
      ),
    );
    expect(rule.conditions.all[0]).toEqual({
      field: 'counterparty_iban',
      op: 'is',
      value: PRIVATE_IBAN,
    });
    expect(await eventsOf(t, rule.id, 'allocation.rule_created')).toHaveLength(1);

    const deposit = await createLine(t, {
      amountCents: 50000,
      counterpartyName: 'Jana Petersen',
      counterpartyIban: PRIVATE_IBAN,
      reference: 'Einlage',
    });
    // Money out from the same IBAN is no deposit – the rule does not hold.
    const withdrawal = await createLine(t, {
      amountCents: -20000,
      counterpartyName: 'Jana Petersen',
      counterpartyIban: PRIVATE_IBAN,
      reference: 'Entnahme',
    });

    const counts = await refresh([deposit.id, withdrawal.id]);
    expect(counts.autoApplied).toBe(1);

    expect(await getTransaction(t, deposit.id)).toMatchObject({ state: 'allocated', openCents: 0 });
    expect((await getTransaction(t, withdrawal.id)).state).toBe('open');
    const list = await readJson<{ items: { source: string; ruleId: string; targetId: string }[] }>(
      await t.call('GET', `/allocations?transactionId=${deposit.id}`, {
        session: t.sessions.owner,
      }),
      200,
    );
    expect(list.items).toEqual([
      expect.objectContaining({ source: 'rule', ruleId: rule.id, targetId: category }),
    ]);
    const after = allocationRuleSchema.parse(
      await readJson(await t.call('GET', `/rules/${rule.id}`, { session: t.sessions.owner }), 200),
    );
    expect(after.hitCount).toBe(1);
    expect(after.lastHitAt).not.toBeNull();
  });

  it('R-ZUO-03/R-EUR-11 an auto rule books only in the direction of its category; a person may book a refund', async () => {
    const fees = await categoryId(t, 'bank_fees');
    const rule = allocationRuleSchema.parse(
      await readJson(
        await createRule({
          name: 'Gebühren Musterbank',
          conditions: { all: [{ field: 'reference', op: 'contains', value: 'Gebuehr F12' }] },
          action: { kind: 'direct', categoryId: fees },
          autoApply: true,
        }),
        201,
      ),
    );
    const fee = await createLine(t, { amountCents: -1_250, reference: 'Gebuehr F12 Maerz' });
    const refund = await createLine(t, { amountCents: 1_250, reference: 'Gebuehr F12 Erstattung' });
    const counts = await refresh([fee.id, refund.id]);
    expect(counts.autoApplied).toBe(1);
    expect((await getTransaction(t, fee.id)).state).toBe('allocated');
    // Money in on an expense category is left for a person …
    expect((await getTransaction(t, refund.id)).state).toBe('open');
    // … who may book it there: the refund reduces the expense (R-EUR-11).
    const manual = await t.call('POST', '/allocations/direct', {
      session: t.sessions.owner,
      body: { transactionId: refund.id, categoryId: fees },
    });
    expect(manual.status).toBe(201);
    expect((await getTransaction(t, refund.id)).state).toBe('allocated');
    const after = allocationRuleSchema.parse(
      await readJson(await t.call('GET', `/rules/${rule.id}`, { session: t.sessions.owner }), 200),
    );
    expect(after.hitCount).toBe(1);
  });

  it('R-ZUO-05 auto rules only for categories that allow direct booking', async () => {
    const hospitality = await categoryId(t, 'hospitality');
    const response = await createRule({
      name: 'Bewirtung',
      conditions: { all: [{ field: 'counterparty_name', op: 'contains', value: 'Restaurant' }] },
      action: { kind: 'direct', categoryId: hospitality },
      autoApply: true,
    });
    expect(response.status).toBe(422);
    expect((await errorOf(response)).code).toBe('ALLOCATION_DIRECT_NOT_ALLOWED');

    const contactAuto = await createRule({
      name: 'Kunde',
      conditions: { all: [{ field: 'reference', op: 'starts_with', value: 'RE' }] },
      action: { kind: 'contact', contactId: hospitality },
      autoApply: true,
    });
    expect(contactAuto.status).toBe(400);
  });

  it('conditions are fixed operators only; unknown categories are refused', async () => {
    const regex = await createRule({
      name: 'Regex',
      conditions: { all: [{ field: 'reference', op: 'matches', value: '.*' }] },
      action: {
        kind: 'direct',
        categoryId: await categoryId(t, 'bank_fees'),
      },
    });
    expect(regex.status).toBe(400);

    const unknown = await createRule({
      name: 'Unbekannt',
      conditions: { all: [{ field: 'direction', op: 'is', value: 'out' }] },
      action: { kind: 'direct', categoryId: '0190a0a0-0000-7000-8000-000000000000' },
    });
    expect(unknown.status).toBe(400);
  });

  it('a rule is changed, suggests its category, and is archived (never deleted)', async () => {
    const fees = await categoryId(t, 'bank_fees');
    const created = allocationRuleSchema.parse(
      await readJson(
        await createRule({
          name: 'Kontogebühren',
          priority: 10,
          conditions: { all: [{ field: 'reference', op: 'contains', value: 'Kontofuehrung' }] },
          action: { kind: 'direct', categoryId: fees },
        }),
        201,
      ),
    );
    const updated = allocationRuleSchema.parse(
      await readJson(
        await t.call('PUT', `/rules/${created.id}`, {
          session: t.sessions.member,
          body: {
            name: 'Kontoführung',
            priority: 5,
            conditions: {
              all: [
                { field: 'reference', op: 'contains', value: 'Kontofuehrung' },
                { field: 'amount', op: 'between', minCents: 100, maxCents: 2000 },
              ],
            },
            action: { kind: 'direct', categoryId: fees },
            autoApply: false,
          },
        }),
        200,
      ),
    );
    expect(updated).toMatchObject({ name: 'Kontoführung', priority: 5 });

    const line = await createLine(t, {
      amountCents: -990,
      reference: 'Entgelt Kontofuehrung 02/2027',
    });
    await refresh([line.id]);
    const suggestions = await suggestionsOf(line.id);
    const direct = suggestions.find((suggestion) => suggestion.proposal.kind === 'direct');
    expect(direct?.proposal).toEqual({ kind: 'direct', categoryId: fees, ruleId: created.id });

    // Accepting it books directly and counts a hit of the rule.
    const booked = allocationResultSchema.parse(
      await readJson(
        await t.call('POST', '/allocations/direct', {
          session: t.sessions.owner,
          body: { transactionId: line.id, categoryId: fees, suggestionId: direct?.id },
        }),
        201,
      ),
    );
    expect(booked.allocations[0]).toMatchObject({ source: 'suggestion', ruleId: created.id });

    const removed = await t.call('DELETE', `/rules/${created.id}`, { session: t.sessions.owner });
    expect(removed.status).toBe(204);
    expect(
      (await t.call('GET', `/rules/${created.id}`, { session: t.sessions.owner })).status,
    ).toBe(404);
    const rules = ruleListResponseSchema.parse(
      await readJson(await t.call('GET', '/rules', { session: t.sessions.readonly }), 200),
    );
    expect(rules.items.map((rule) => rule.id)).not.toContain(created.id);
    expect(await eventsOf(t, created.id, 'allocation.rule_archived')).toHaveLength(1);
  });

  it('an allocation becomes a rule draft: IBAN and direction → the contact', async () => {
    const iban = 'DE44990123453000000005';
    const customer = await createCustomer(t, t.bed.workspaces.a, {
      name: 'Hafenkontor Nord',
      iban,
    });
    const invoice = await finalizedInvoice(t, customer, 4400);
    const line = await createLine(t, {
      amountCents: 4400,
      counterpartyIban: iban,
      counterpartyName: 'Hafenkontor Nord',
    });
    const done = allocationResultSchema.parse(
      await readJson(
        await t.call('POST', '/allocations', {
          session: t.sessions.owner,
          body: {
            transactionId: line.id,
            targets: [{ type: 'invoice', id: invoice.id, amountCents: 4400 }],
          },
        }),
        201,
      ),
    );

    const draft = ruleDraftResponseSchema.parse(
      await readJson(
        await t.call('GET', `/allocations/${done.allocations[0]?.id ?? ''}/rule-draft`, {
          session: t.sessions.readonly,
        }),
        200,
      ),
    );
    expect(draft).toEqual({
      name: 'Hafenkontor Nord',
      priority: 100,
      conditions: {
        all: [
          { field: 'counterparty_iban', op: 'is', value: iban },
          { field: 'direction', op: 'is', value: 'in' },
        ],
      },
      action: { kind: 'contact', contactId: customer },
      autoApply: false,
      active: true,
    });
  });
});

describe('work lists (ALC-09)', () => {
  it('bank lines without document and receipts without payment, by period', async () => {
    const line = await createLine(t, { amountCents: -3300, bookingDate: '2027-01-15' });
    const receipt = await finalizedReceipt(t, { receiptDate: '2027-01-20' });

    const lines = unallocatedTransactionsResponseSchema.parse(
      await readJson(
        await t.call('GET', '/worklists/transactions?from=2027-01-01&to=2027-01-31', {
          session: t.sessions.readonly,
        }),
        200,
      ),
    );
    expect(lines.items.map((item) => item.id)).toEqual([line.id]);

    const receipts = unpaidReceiptsResponseSchema.parse(
      await readJson(
        await t.call('GET', '/worklists/receipts?from=2027-01-01&to=2027-01-31', {
          session: t.sessions.readonly,
        }),
        200,
      ),
    );
    expect(receipts.items.map((item) => item.id)).toEqual([receipt.id]);

    const invalid = await t.call('GET', '/worklists/receipts?from=2027-02-01&to=2027-01-01', {
      session: t.sessions.readonly,
    });
    expect(invalid.status).toBe(400);
  });
});
