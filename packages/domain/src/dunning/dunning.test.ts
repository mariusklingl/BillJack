import { DEFAULT_DUNNING_LEVELS } from '@billjack/contracts';
import { describe, expect, it } from 'vitest';
import {
  daysOverdue,
  dunningTotal,
  resolveDunningText,
  suggestDunningLevel,
  unknownDunningPlaceholders,
} from './dunning.ts';

describe('daysOverdue', () => {
  it('counts calendar days across month ends', () => {
    expect(daysOverdue('2027-01-31', '2027-02-01')).toBe(1);
    expect(daysOverdue('2027-01-31', '2027-02-07')).toBe(7);
    expect(daysOverdue('2027-02-28', '2027-03-14')).toBe(14);
    expect(daysOverdue('2027-04-30', '2027-05-28')).toBe(28);
  });

  it('counts across the turn of the year and a leap day', () => {
    expect(daysOverdue('2027-12-25', '2028-01-01')).toBe(7);
    expect(daysOverdue('2027-12-31', '2028-01-28')).toBe(28);
    expect(daysOverdue('2028-02-28', '2028-03-01')).toBe(2);
    expect(daysOverdue('2027-02-28', '2027-03-01')).toBe(1);
  });

  it('is 0 on the due date and negative before it', () => {
    expect(daysOverdue('2027-03-05', '2027-03-05')).toBe(0);
    expect(daysOverdue('2027-03-05', '2027-03-01')).toBe(-4);
  });
});

describe('suggestDunningLevel (defaults 7 / 14 / 28 days)', () => {
  const levels = DEFAULT_DUNNING_LEVELS;

  it('R-MAHN-01: no next level while the payment deadline of the last letter runs', () => {
    expect(suggestDunningLevel(levels, 60, 1, true)).toBeNull();
    expect(suggestDunningLevel(levels, 60, 1, false)).toBe(2);
    // Without a letter there is no deadline to wait for.
    expect(suggestDunningLevel(levels, 60, null, false)).toBe(1);
  });

  it('suggests nothing before the first level', () => {
    expect(suggestDunningLevel(levels, 0, null)).toBeNull();
    expect(suggestDunningLevel(levels, 6, null)).toBeNull();
  });

  it('the reminder from day 7, the 1st dunning from 14, the 2nd from 28', () => {
    expect(suggestDunningLevel(levels, 7, null)).toBe(1);
    expect(suggestDunningLevel(levels, 13, 1)).toBeNull();
    expect(suggestDunningLevel(levels, 14, 1)).toBe(2);
    expect(suggestDunningLevel(levels, 28, 2)).toBe(3);
    expect(suggestDunningLevel(levels, 90, 3)).toBeNull();
  });

  it('R-MAHN-01: without any letter it suggests the reminder, however long the invoice is overdue', () => {
    // Due 2027-02-01, nothing sent, today 2027-03-03: 30 days – still the reminder, not the
    // 2nd dunning whose text speaks of an earlier reminder.
    const overdue = daysOverdue('2027-02-01', '2027-03-03');
    expect(overdue).toBe(30);
    expect(suggestDunningLevel(levels, overdue, null)).toBe(1);
    const text = levels.find((entry) => entry.level === 1)?.letterText ?? '';
    expect(text).not.toMatch(/trotz Erinnerung/);
    expect(suggestDunningLevel(levels, 20, null)).toBe(1);
  });

  it('R-MAHN-01: a higher level only follows the one before it, one step at a time', () => {
    expect(suggestDunningLevel(levels, 60, 1)).toBe(2);
    expect(suggestDunningLevel(levels, 60, 2)).toBe(3);
    // Levels need not be numbered without gaps.
    const gapped = [
      { level: 1, daysAfterDue: 7 },
      { level: 3, daysAfterDue: 28 },
    ];
    expect(suggestDunningLevel(gapped, 40, 1)).toBe(3);
    expect(suggestDunningLevel(gapped, 20, 1)).toBeNull();
  });

  it('crossing a month and a year end: due 2027-12-20, reminder on 2027-12-27, 2nd dunning on 2028-01-17', () => {
    expect(suggestDunningLevel(levels, daysOverdue('2027-12-20', '2027-12-26'), null)).toBeNull();
    expect(suggestDunningLevel(levels, daysOverdue('2027-12-20', '2027-12-27'), null)).toBe(1);
    expect(suggestDunningLevel(levels, daysOverdue('2027-12-20', '2028-01-03'), 1)).toBe(2);
    expect(suggestDunningLevel(levels, daysOverdue('2027-12-20', '2028-01-16'), 2)).toBeNull();
    expect(suggestDunningLevel(levels, daysOverdue('2027-12-20', '2028-01-17'), 2)).toBe(3);
  });
});

describe('R-MAHN-01: amounts are only what was entered', () => {
  it('adds the entered fee and interest to the open amount, nothing else', () => {
    expect(dunningTotal({ openCents: 25_500, feeCents: 0, interestCents: 0 })).toBe(25_500);
    expect(dunningTotal({ openCents: 25_500, feeCents: 500, interestCents: 123 })).toBe(26_123);
  });

  it('no level carries a fee by default', () => {
    expect(DEFAULT_DUNNING_LEVELS.map((level) => level.feeCents)).toEqual([null, null, null]);
  });
});

describe('dunning texts', () => {
  it('resolves the known placeholders once, as plain text', () => {
    expect(
      resolveDunningText('Offen: {{dunning.total}} bis {{ dunning.payment_deadline }}.', {
        'dunning.total': '{{company.name}}',
        'dunning.payment_deadline': '12.03.2027',
      }),
    ).toBe('Offen: {{company.name}} bis 12.03.2027.');
  });

  it('leaves unknown keys visible and names them', () => {
    const text = 'Hallo {{offer.number}} {{dunning.fee}}';
    expect(resolveDunningText(text, { 'dunning.fee': '5,00 €' })).toBe(
      'Hallo {{offer.number}} 5,00 €',
    );
    expect(unknownDunningPlaceholders(text)).toEqual(['offer.number']);
  });

  it('every default text uses only known placeholders', () => {
    for (const level of DEFAULT_DUNNING_LEVELS) {
      expect(unknownDunningPlaceholders(level.subject + level.letterText + level.mailBody)).toEqual(
        [],
      );
    }
  });
});
