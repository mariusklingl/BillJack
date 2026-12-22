import { describe, expect, it } from 'vitest';
import {
  candidate,
  categories,
  catFee,
  ID,
  likelyFee,
  sureInvoice,
  txFee,
  txInvoice,
} from './allocation-test-kit.tsx';
import { bucketOf, bySureness, cardOf, hintOf, lookupOf } from './view.ts';

const lookup = lookupOf([candidate({})], categories);

describe('suggestions in the queue', () => {
  it('puts sure before likely and drops decided suggestions', () => {
    const rejected = { ...sureInvoice, id: 'x', status: 'rejected' as const };
    expect(bySureness([likelyFee, sureInvoice, rejected]).map((one) => one.id)).toEqual([
      sureInvoice.id,
      likelyFee.id,
    ]);
  });

  it('groups a line by its best open suggestion', () => {
    expect(bucketOf([sureInvoice])).toBe('sure');
    expect(bucketOf([likelyFee])).toBe('likely');
    expect(bucketOf([])).toBe('none');
    expect(bucketOf(undefined)).toBe('none');
  });

  it('names the document or the category in the hint', () => {
    expect(hintOf(txInvoice, [sureInvoice], lookup)).toBe('RE-2027-001');
    expect(hintOf(txFee, [likelyFee], lookup)).toBe(`Direkt: ${catFee.name}`);
    expect(hintOf(txFee, undefined, lookup)).toBe('…');
    expect(hintOf({ ...txFee, state: 'ignored' }, [], lookup)).toBe('Ignoriert');
  });

  it('turns a sure match into a certain card with the consequence', () => {
    const card = cardOf(sureInvoice, txInvoice, lookup);
    expect(card.confidence).toBe('certain');
    expect(card.subject.title).toBe('Rechnung RE-2027-001');
    expect(card.subject.amount).toBe(11_900);
    expect(card.consequence).toMatch(/Danach gilt RE-2027-001 als bezahlt/);
    expect(card.reason).toBe('Nummer im Verwendungszweck, gleicher Betrag.');
  });

  it('says what stays open after a partial amount', () => {
    const partial = {
      ...sureInvoice,
      proposal: {
        kind: 'match' as const,
        targets: [{ type: 'invoice' as const, id: ID.invoice1, amountCents: 5_000 }],
      },
    };
    expect(cardOf(partial, txInvoice, lookup).consequence).toMatch(/Danach bleiben 69,00.€ offen/);
  });
});
