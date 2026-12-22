import type { ReceiptCheckFinding } from '@billjack/contracts';
import { describe, expect, it } from 'vitest';
import { duplicateIdOf, findingText, itemIndexOf } from './check-messages.ts';

const finding = (patch: Partial<ReceiptCheckFinding>): ReceiptCheckFinding => ({
  code: 'receipt_date_missing',
  severity: 'blocker',
  path: 'receiptDate',
  ...patch,
});

describe('check messages', () => {
  it('finds the item a path points to', () => {
    expect(itemIndexOf('items.2.amountCents')).toBe(2);
    expect(itemIndexOf('items')).toBeNull();
    expect(itemIndexOf(null)).toBeNull();
  });

  it('R-EUR-10: names the position and the detail a category asks for', () => {
    const text = findingText(
      finding({
        code: 'item_detail_missing',
        path: 'items.1.details.occasion',
        detail: { key: 'occasion' },
      }),
    );
    expect(text).toContain('Position 2');
    expect(text).toContain('Anlass');
  });

  it('gives every code a sentence of its own, never the code itself', () => {
    expect(findingText(finding({ code: 'counterparty_missing' }))).not.toMatch(/counterparty/);
  });

  it('RCP-11: takes the other receipt from a duplicate note', () => {
    expect(
      duplicateIdOf(
        finding({ code: 'duplicate_file', severity: 'info', detail: { receiptId: 'x' } }),
      ),
    ).toBe('x');
    expect(duplicateIdOf(finding({}))).toBeNull();
  });
});
