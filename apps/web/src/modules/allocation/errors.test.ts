import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/index.ts';
import { allocationNotice } from './errors.ts';

const failure = (code: ApiError['code'], status: number, details: Record<string, unknown> = {}) =>
  new ApiError({ code, status, details });

// The details are those the API tests of the allocation (3.1a) check.
describe('allocationNotice', () => {
  it('names the open amount of the bank line (R-ZUO-02)', () => {
    const notice = allocationNotice(
      failure('ALLOCATION_EXCEEDS_TRANSACTION', 409, { openCents: 5000 }),
    );
    expect(notice.title).toBe('Das ist mehr, als die Bewegung noch hält.');
    expect(notice.text).toMatch(/50,00.€/);
  });

  it('names the open amount of the document (R-ZUO-02)', () => {
    const notice = allocationNotice(
      failure('ALLOCATION_EXCEEDS_DOCUMENT', 409, {
        targetId: '01939c4e-0000-7000-8000-000000000e01',
        openCents: 2000,
      }),
    );
    expect(notice.text).toMatch(/20,00.€/);
  });

  it('carries the locked year (R-ZUO-08)', () => {
    const notice = allocationNotice(failure('ALLOCATION_PERIOD_LOCKED', 409, { taxYear: 2026 }));
    expect(notice.lockedYear).toBe(2026);
    expect(notice.title).toBe('Das Jahr 2026 ist abgeschlossen.');
  });

  it('says that write-off is off when the limit is 0 (R-ZUO-04)', () => {
    const notice = allocationNotice(
      failure('ALLOCATION_WRITEOFF_LIMIT', 422, { limitCents: 0, restCents: 1 }),
    );
    expect(notice.title).toBe('Ausbuchen ist ausgeschaltet.');
  });

  it('names the limit and the rest of a refused write-off (R-ZUO-04)', () => {
    const notice = allocationNotice(
      failure('ALLOCATION_WRITEOFF_LIMIT', 422, { limitCents: 500, restCents: 501 }),
    );
    expect(notice.title).toMatch(/bis 5,00.€ – hier fehlen 5,01.€/);
  });

  it('R-ZUO-09: a refused discount says why and points to correction or write-off', () => {
    const none = allocationNotice(
      failure('ALLOCATION_DISCOUNT_NOT_ALLOWED', 422, {
        reason: 'no_payment',
        limitCents: 10_000,
        restCents: 100_000,
      }),
    );
    expect(none.title).toBe('Skonto gibt es nur zusammen mit einer Zahlung.');
    expect(none.text).toMatch(/korrigiere die Rechnung oder buche den Rest aus/);
    const above = allocationNotice(
      failure('ALLOCATION_DISCOUNT_NOT_ALLOWED', 422, {
        reason: 'above_limit',
        limitCents: 1_000,
        restCents: 1_001,
      }),
    );
    expect(above.title).toMatch(/höchstens 10,00.€ – offen sind 10,01.€/);
  });

  it('does not trust details of the wrong shape', () => {
    const notice = allocationNotice(
      failure('ALLOCATION_EXCEEDS_TRANSACTION', 409, { openCents: 'viel' }),
    );
    expect(notice.title).toBe('Das ist mehr, als die Bewegung noch hält.');
    expect(notice.text).toBeUndefined();
    expect(
      allocationNotice(failure('ALLOCATION_PERIOD_LOCKED', 409, {})).lockedYear,
    ).toBeUndefined();
  });

  it('falls back to the general wording for other errors', () => {
    expect(allocationNotice(new Error('boom')).title).toBeTruthy();
  });
});
