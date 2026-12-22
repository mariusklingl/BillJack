import { describe, expect, it } from 'vitest';
import { businessDate, clockFor, fixedClock, testNow } from './clock.ts';

describe('clock', () => {
  it('derives the business date in the workspace time zone', () => {
    expect(businessDate(new Date('2026-12-31T22:59:59Z'), 'Europe/Berlin')).toBe('2026-12-31');
    expect(businessDate(new Date('2026-12-31T23:00:00Z'), 'Europe/Berlin')).toBe('2027-01-01');
    // Summer time: UTC+2.
    expect(businessDate(new Date('2027-06-30T22:00:00Z'), 'Europe/Berlin')).toBe('2027-07-01');
    expect(businessDate(new Date('2027-06-30T22:00:00Z'), 'UTC')).toBe('2027-06-30');
  });

  it('gives tests a fixed, movable time', () => {
    const now = testNow('2027-03-05T09:30:00.000Z');
    const clock = clockFor('Europe/Berlin', now.now);
    expect(clock.today()).toBe('2027-03-05');
    now.advance(15 * 60 * 60 * 1000);
    expect(clock.today()).toBe('2027-03-06');
    expect(fixedClock('2027-03-05T23:30:00Z').today()).toBe('2027-03-06');
  });

  it('refuses unknown time zones', () => {
    expect(() => clockFor('Mars/Olympus')).toThrow();
  });
});
