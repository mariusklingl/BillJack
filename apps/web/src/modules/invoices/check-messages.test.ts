import { INVOICE_CHECK_CODES, type InvoiceCheckFinding } from '@billjack/contracts';
import { describe, expect, it } from 'vitest';
import { findingText } from './check-messages.ts';

const finding = (code: InvoiceCheckFinding['code'], rest: Partial<InvoiceCheckFinding> = {}) =>
  ({ code, severity: 'blocker', path: null, ...rest }) satisfies InvoiceCheckFinding;

describe('findingText', () => {
  it.each(INVOICE_CHECK_CODES)('every check code has a German sentence: %s', (code) => {
    const text = findingText(finding(code));
    expect(text).not.toMatch(/^finding_/);
    expect(text.length).toBeGreaterThan(10);
    expect(text).not.toMatch(/\{\w+\}/);
  });

  it('names the position, the excerpt and the missing parts', () => {
    expect(findingText(finding('item_name_missing', { path: 'items.2.name' }))).toBe(
      'Position 3 hat keine Bezeichnung.',
    );
    expect(
      findingText(
        finding('tax_statement_in_text', {
          path: 'headerText',
          detail: { excerpt: 'zzgl. 19 % MwSt.' },
        }),
      ),
    ).toContain('„zzgl. 19 % MwSt.“');
    expect(
      findingText(finding('company_incomplete', { detail: { missing: ['name', 'tax_status'] } })),
    ).toBe('Dein Firmenprofil ist unvollständig: Firmenname, Steuerstatus.');
    expect(
      findingText(
        finding('date_before_last_invoice', {
          severity: 'confirm',
          path: 'invoiceDate',
          detail: { lastInvoiceDate: '2027-06-20', lastInvoiceNumber: 'RE-2044' },
        }),
      ),
    ).toContain('RE-2044 vom 20.06.2027');
  });
});
