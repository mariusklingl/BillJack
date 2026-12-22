import { describe, expect, it } from 'vitest';
import {
  coverageGapsOfYear,
  findCoverageGaps,
  mergeRanges,
  type CoverageConfirmationInput,
  type CoverageImport,
} from './coverage.ts';

const period = (from: string, to: string): CoverageImport => ({ from, to });
const confirmed = (id: string, from: string, to: string): CoverageConfirmationInput => ({
  id,
  from,
  to,
  kind: 'confirmed',
  withdrawsId: null,
});
const withdrawn = (
  id: string,
  of: string,
  from: string,
  to: string,
): CoverageConfirmationInput => ({
  id,
  from,
  to,
  kind: 'withdrawn',
  withdrawsId: of,
});

const BASE = { today: '2027-06-30', gapDays: 10, staleDays: 14 };
const run = (
  imports: CoverageImport[],
  confirmations: CoverageConfirmationInput[] = [],
  overrides: Partial<typeof BASE> = {},
) => findCoverageGaps({ ...BASE, ...overrides, imports, confirmations });

describe('mergeRanges', () => {
  it('R-BANK-07: sorts, merges overlapping and adjacent stretches, keeps a hole open', () => {
    expect(
      mergeRanges([
        { from: '2027-03-01', to: '2027-03-31' },
        { from: '2027-01-01', to: '2027-01-31' },
        { from: '2027-02-01', to: '2027-02-10' },
        { from: '2027-02-05', to: '2027-02-28' },
      ]),
    ).toEqual([{ from: '2027-01-01', to: '2027-03-31' }]);
    expect(
      mergeRanges([
        { from: '2027-01-01', to: '2027-01-31' },
        { from: '2027-02-02', to: '2027-02-28' },
      ]),
    ).toHaveLength(2);
  });
});

describe('findCoverageGaps – coverage and gaps (R-BANK-07)', () => {
  it('R-BANK-07: adjacent periods are one stretch without a gap', () => {
    const report = run([period('2027-04-01', '2027-04-30'), period('2027-05-01', '2027-05-31')]);
    expect(report.covered).toEqual([{ from: '2027-04-01', to: '2027-05-31' }]);
    expect(report.gaps).toEqual([]);
  });

  it('R-BANK-07: overlapping periods merge and do not leave a gap', () => {
    const report = run([period('2027-04-01', '2027-04-20'), period('2027-04-10', '2027-05-15')]);
    expect(report.covered).toEqual([{ from: '2027-04-01', to: '2027-05-15' }]);
    expect(report.gaps).toEqual([]);
  });

  it('R-BANK-07: a period inside another adds nothing, the order of the imports does not matter', () => {
    const report = run([
      period('2027-05-01', '2027-05-31'),
      period('2027-04-01', '2027-06-20'),
      period('2027-05-05', '2027-05-06'),
    ]);
    expect(report.covered).toEqual([{ from: '2027-04-01', to: '2027-06-20' }]);
  });

  it('R-BANK-07: a stretch exactly at the threshold is no gap, one day more is', () => {
    // 11.04.–20.04. are 10 missing days: April 10 is the last covered day, April 21 the next.
    const atThreshold = run([
      period('2027-04-01', '2027-04-10'),
      period('2027-04-21', '2027-05-31'),
    ]);
    expect(atThreshold.gaps).toEqual([]);
    const above = run([period('2027-04-01', '2027-04-10'), period('2027-04-22', '2027-05-31')]);
    expect(above.gaps).toEqual([{ from: '2027-04-11', to: '2027-04-21', days: 11 }]);
  });

  it('R-BANK-07: the threshold is a setting – the same stretch is a gap at 5 days', () => {
    const imports = [period('2027-04-01', '2027-04-10'), period('2027-04-21', '2027-05-31')];
    expect(run(imports, [], { gapDays: 5 }).gaps).toEqual([
      { from: '2027-04-11', to: '2027-04-20', days: 10 },
    ]);
  });

  it('R-BANK-07: two gaps between three periods are both found, earliest first', () => {
    const report = run([
      period('2027-01-01', '2027-01-31'),
      period('2027-03-01', '2027-03-31'),
      period('2027-05-01', '2027-05-31'),
    ]);
    expect(report.gaps.map((gap) => `${gap.from}…${gap.to}`)).toEqual([
      '2027-02-01…2027-02-28',
      '2027-04-01…2027-04-30',
    ]);
  });

  it('R-BANK-07: a gap across the turn of the year is one gap', () => {
    const report = run([period('2026-11-01', '2026-11-30'), period('2027-01-20', '2027-02-28')]);
    expect(report.gaps).toEqual([{ from: '2026-12-01', to: '2027-01-19', days: 50 }]);
  });

  it('R-BANK-07: leap day counts as a day', () => {
    const report = run(
      [period('2028-01-01', '2028-02-10'), period('2028-03-01', '2028-03-31')],
      [],
      { today: '2028-04-02' },
    );
    // 11.02. … 29.02.: 19 days.
    expect(report.gaps).toEqual([{ from: '2028-02-11', to: '2028-02-29', days: 19 }]);
  });

  it('R-BANK-07: a period without dates counts for nothing', () => {
    const report = run([{ from: null, to: null }, period('2027-04-01', '2027-04-30')]);
    expect(report.covered).toEqual([{ from: '2027-04-01', to: '2027-04-30' }]);
  });

  it('R-BANK-07: time before the first import is no gap', () => {
    const report = run([period('2027-05-01', '2027-05-31')]);
    expect(report.firstDay).toBe('2027-05-01');
    expect(report.gaps).toEqual([]);
  });
});

describe('findCoverageGaps – confirmations (R-BANK-07)', () => {
  const imports = [period('2027-04-01', '2027-04-30'), period('2027-06-01', '2027-06-20')];

  it('R-BANK-07: a confirmation over the whole gap removes it and is reported as in force', () => {
    const report = run(imports, [confirmed('c1', '2027-05-01', '2027-05-31')]);
    expect(report.gaps).toEqual([]);
    expect(report.confirmed).toEqual([{ id: 'c1', from: '2027-05-01', to: '2027-05-31' }]);
  });

  it('R-BANK-07: a confirmation larger than the gap does the same', () => {
    expect(run(imports, [confirmed('c1', '2027-04-15', '2027-06-10')]).gaps).toEqual([]);
  });

  it('R-BANK-07: a partly confirmed gap leaves what is still open – if it is still above the threshold', () => {
    // Gap 01.05.–31.05. (31 days); 01.05.–10.05. confirmed leaves 11.05.–31.05. (21 days).
    const report = run(imports, [confirmed('c1', '2027-05-01', '2027-05-10')]);
    expect(report.gaps).toEqual([{ from: '2027-05-11', to: '2027-05-31', days: 21 }]);
  });

  it('R-BANK-07: a confirmation in the middle can split a gap into two', () => {
    const report = run(imports, [confirmed('c1', '2027-05-12', '2027-05-18')]);
    expect(report.gaps).toEqual([
      { from: '2027-05-01', to: '2027-05-11', days: 11 },
      { from: '2027-05-19', to: '2027-05-31', days: 13 },
    ]);
  });

  it('R-BANK-07: what a partial confirmation leaves at the threshold or below is no gap', () => {
    // 31 days minus 21 confirmed = 10 left: not above the threshold.
    expect(run(imports, [confirmed('c1', '2027-05-01', '2027-05-21')]).gaps).toEqual([]);
  });

  it('R-BANK-07: a withdrawn confirmation counts for nothing – the gap is back', () => {
    const report = run(imports, [
      confirmed('c1', '2027-05-01', '2027-05-31'),
      withdrawn('w1', 'c1', '2027-05-01', '2027-05-31'),
    ]);
    expect(report.gaps).toEqual([{ from: '2027-05-01', to: '2027-05-31', days: 31 }]);
    expect(report.confirmed).toEqual([]);
  });

  it('R-BANK-07: confirming again after a withdrawal is in force again', () => {
    const report = run(imports, [
      confirmed('c1', '2027-05-01', '2027-05-31'),
      withdrawn('w1', 'c1', '2027-05-01', '2027-05-31'),
      confirmed('c2', '2027-05-01', '2027-05-31'),
    ]);
    expect(report.gaps).toEqual([]);
    expect(report.confirmed.map((range) => range.id)).toEqual(['c2']);
  });

  it('R-BANK-07: a confirmation before the first import does not make a gap before it', () => {
    const report = run(
      [period('2027-05-01', '2027-05-31')],
      [confirmed('c1', '2027-01-01', '2027-02-10')],
    );
    expect(report.gaps).toEqual([]);
  });

  it('R-BANK-07: a confirmation after the last import moves the last covered day and the age', () => {
    const report = run(
      [period('2027-04-01', '2027-04-30')],
      [confirmed('c1', '2027-05-01', '2027-06-25')],
    );
    expect(report.lastCoveredDay).toBe('2027-06-25');
    expect(report.daysSinceLastCovered).toBe(5);
    expect(report.stale).toBe(false);
    expect(report.gaps).toEqual([]);
  });

  it('R-BANK-07: a confirmation that does not touch the last import leaves the days between as a gap', () => {
    const report = run(
      [period('2027-04-01', '2027-04-30')],
      [confirmed('c1', '2027-06-01', '2027-06-25')],
    );
    expect(report.gaps).toEqual([{ from: '2027-05-01', to: '2027-05-31', days: 31 }]);
  });
});

describe('findCoverageGaps – stale import and accounts without import (R-BANK-07)', () => {
  it('R-BANK-07: the last covered day exactly at the threshold is not stale, one day more is', () => {
    const at = run([period('2027-06-01', '2027-06-16')]);
    expect(at.daysSinceLastCovered).toBe(14);
    expect(at.stale).toBe(false);
    const over = run([period('2027-06-01', '2027-06-15')]);
    expect(over.daysSinceLastCovered).toBe(15);
    expect(over.stale).toBe(true);
  });

  it('R-BANK-07: the last covered day is the end of the last period, whatever the order of the imports', () => {
    const report = run([period('2027-06-01', '2027-06-25'), period('2027-01-01', '2027-02-28')]);
    expect(report.lastCoveredDay).toBe('2027-06-25');
  });

  it('R-BANK-07: an end in the future is 0 days old, not negative', () => {
    expect(run([period('2027-06-01', '2027-07-05')]).daysSinceLastCovered).toBe(0);
  });

  it('R-BANK-07: no import – no gaps, not stale, "hasImports" is false', () => {
    const report = run([], [confirmed('c1', '2027-01-01', '2027-02-01')]);
    expect(report).toMatchObject({
      hasImports: false,
      gaps: [],
      covered: [],
      lastCoveredDay: null,
      daysSinceLastCovered: null,
      stale: false,
    });
  });

  it('R-BANK-07: imports without any period count as no import', () => {
    expect(run([{ from: null, to: null }]).hasImports).toBe(false);
  });
});

describe('coverageGapsOfYear (hint of the year-end check)', () => {
  const closed = { today: '2028-02-01' };

  it('R-BANK-07: gaps that touch the year are listed, others are not', () => {
    const report = run(
      [
        period('2026-01-01', '2026-02-28'),
        period('2026-06-01', '2027-03-31'),
        period('2027-06-01', '2027-12-31'),
      ],
      [],
      closed,
    );
    expect(coverageGapsOfYear(report, 2027, 10, closed.today)).toEqual([
      { from: '2027-04-01', to: '2027-05-31' },
    ]);
    expect(coverageGapsOfYear(report, 2026, 10, closed.today)).toEqual([
      { from: '2026-03-01', to: '2026-05-31' },
    ]);
  });

  it('R-BANK-07: coverage that stops before 31.12. of a finished year is reported as missing end', () => {
    const report = run([period('2027-01-01', '2027-11-20')], [], closed);
    expect(coverageGapsOfYear(report, 2027, 10, closed.today)).toEqual([
      { from: '2027-11-21', to: '2027-12-31' },
    ]);
  });

  it('R-BANK-07: up to the threshold before 31.12. is fine; the year that is not over is not asked', () => {
    const near = run([period('2027-01-01', '2027-12-21')], [], closed);
    expect(coverageGapsOfYear(near, 2027, 10, closed.today)).toEqual([]);
    const running = run([period('2027-01-01', '2027-03-20')]);
    expect(coverageGapsOfYear(running, 2027, 10, '2027-06-30')).toEqual([]);
  });

  it('R-BANK-07: an account that starts after the year, or has no import, says nothing', () => {
    const later = run([period('2028-01-01', '2028-01-31')], [], closed);
    expect(coverageGapsOfYear(later, 2027, 10, closed.today)).toEqual([]);
    expect(coverageGapsOfYear(run([]), 2027, 10, closed.today)).toEqual([]);
  });

  it('R-BANK-07: a confirmed end of the year closes the missing end', () => {
    const report = run(
      [period('2027-01-01', '2027-11-20')],
      [confirmed('c1', '2027-11-21', '2027-12-31')],
      closed,
    );
    expect(coverageGapsOfYear(report, 2027, 10, closed.today)).toEqual([]);
  });
});

describe('findCoverageGaps – statements of one file and skipped lines', () => {
  it('R-BANK-07: a file with the statements of January and March leaves February as a gap', () => {
    const report = run([
      {
        from: '2027-01-01',
        to: '2027-03-31',
        statementPeriods: [
          { from: '2027-01-01', to: '2027-01-31' },
          { from: '2027-03-01', to: '2027-03-31' },
        ],
      },
    ]);
    expect(report.covered).toEqual([
      { from: '2027-01-01', to: '2027-01-31' },
      { from: '2027-03-01', to: '2027-03-31' },
    ]);
    expect(report.gaps).toEqual([{ from: '2027-02-01', to: '2027-02-28', days: 28 }]);
  });

  it('R-BANK-07: adjacent statements of one file stay one stretch; a later import fills the gap', () => {
    const file = {
      from: '2027-01-01',
      to: '2027-03-31',
      statementPeriods: [
        { from: '2027-01-01', to: '2027-01-31' },
        { from: '2027-02-01', to: '2027-02-28' },
        { from: '2027-03-01', to: '2027-03-31' },
      ],
    };
    expect(run([file]).gaps).toEqual([]);
    const holes: CoverageImport = {
      from: '2027-01-01',
      to: '2027-03-31',
      statementPeriods: [
        { from: '2027-01-01', to: '2027-01-31' },
        { from: '2027-03-01', to: '2027-03-31' },
      ],
    };
    expect(run([holes]).gaps).toHaveLength(1);
    expect(run([holes, period('2027-02-01', '2027-02-28')]).gaps).toEqual([]);
  });

  it('R-BANK-01/R-BANK-07: an import that skipped unreadable lines is named as incomplete', () => {
    const report = run([
      { ...period('2027-01-01', '2027-01-31'), id: 'imp-1', rowsInvalid: 0 },
      { ...period('2027-02-01', '2027-02-28'), id: 'imp-2', rowsInvalid: 2 },
    ]);
    expect(report.gaps).toEqual([]);
    expect(report.incomplete).toEqual([
      { importId: 'imp-2', from: '2027-02-01', to: '2027-02-28', rowsInvalid: 2 },
    ]);
    // The year-end hint counts it like a gap.
    expect(coverageGapsOfYear(report, 2027, 10, '2027-03-01')).toEqual([
      { from: '2027-02-01', to: '2027-02-28' },
    ]);
  });
});
