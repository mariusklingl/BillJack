import { describe, expect, it } from 'vitest';
import { previousDay, taxStatusAt, withValidity } from './tax-status.ts';

const early = { id: '0001', validFrom: '2024-03-01', regime: 'small_business' };
const change = { id: '0002', validFrom: '2028-01-01', regime: 'standard' };
const correction = { id: '0003', validFrom: '2028-01-01', regime: 'small_business' };

describe('taxStatusAt', () => {
  it('R-KU-03: gives the entry in force on days before, on and after a change', () => {
    const periods = [early, change];
    expect(taxStatusAt(periods, '2024-02-29')).toBeNull();
    expect(taxStatusAt(periods, '2024-03-01')).toBe(early);
    expect(taxStatusAt(periods, '2027-12-31')).toBe(early);
    expect(taxStatusAt(periods, '2028-01-01')).toBe(change);
    expect(taxStatusAt(periods, '2030-06-15')).toBe(change);
  });

  it('R-KU-03: of two entries with the same start the one recorded later counts', () => {
    expect(taxStatusAt([early, change, correction], '2028-01-01')).toBe(correction);
    expect(taxStatusAt([correction, change, early], '2028-05-05')).toBe(correction);
    expect(taxStatusAt([correction, change, early], '2027-12-31')).toBe(early);
  });

  it('R-KU-03: does not depend on the order of the input', () => {
    expect(taxStatusAt([change, early], '2027-01-01')).toBe(early);
  });
});

describe('withValidity', () => {
  it('R-KU-03: ends an entry the day before the next one starts and leaves the last open', () => {
    const [newest, oldest] = withValidity([early, change]);
    expect(newest).toMatchObject({ id: '0002', validTo: null, superseded: false });
    expect(oldest).toMatchObject({ id: '0001', validTo: '2027-12-31', superseded: false });
  });

  it('R-KU-03: marks the replaced entry as superseded and keeps it in the history', () => {
    const result = withValidity([early, change, correction]);
    expect(result.map((row) => row.id)).toEqual(['0003', '0002', '0001']);
    expect(result[0]).toMatchObject({ superseded: false, validTo: null });
    expect(result[1]).toMatchObject({ superseded: true, validTo: null });
    expect(result[2]).toMatchObject({ superseded: false, validTo: '2027-12-31' });
  });

  it('R-KU-03: a replaced entry does not shorten the one before it', () => {
    const replaced = { id: '0010', validFrom: '2026-07-01' };
    const replacement = { id: '0011', validFrom: '2026-07-01' };
    const result = withValidity([early, replaced, replacement]);
    expect(result.find((row) => row.id === '0001')?.validTo).toBe('2026-06-30');
  });

  it('returns an empty list for no entries', () => {
    expect(withValidity([])).toEqual([]);
  });
});

describe('previousDay', () => {
  it.each([
    ['2028-01-01', '2027-12-31'],
    ['2028-03-01', '2028-02-29'],
    ['2027-03-01', '2027-02-28'],
    ['2027-06-15', '2027-06-14'],
  ])('%s → %s', (input, expected) => {
    expect(previousDay(input)).toBe(expected);
  });
});
