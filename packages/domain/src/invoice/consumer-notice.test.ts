import { describe, expect, it } from 'vitest';
import { footerWithConsumerNotice } from './consumer-notice.ts';

const NOTICE = 'Wird der Rechnungsbetrag nicht innerhalb von 30 Tagen … (§ 286 Abs. 3 BGB).';
const FOOTER = 'Zahlbar bis zum {{invoice.due_date}}.';

describe('footerWithConsumerNotice', () => {
  it('R-MAHN-01: a customer who is no business gets the notice as its own paragraph, once', () => {
    const once = footerWithConsumerNotice(FOOTER, NOTICE, true);
    expect(once).toBe(`${FOOTER}\n\n${NOTICE}`);
    expect(footerWithConsumerNotice(once, NOTICE, true)).toBe(once);
    expect(footerWithConsumerNotice(null, NOTICE, true)).toBe(NOTICE);
    expect(footerWithConsumerNotice('  ', NOTICE, true)).toBe(NOTICE);
  });

  it('R-MAHN-01: a business gets no notice; switching to one takes the unchanged notice out', () => {
    expect(footerWithConsumerNotice(FOOTER, NOTICE, false)).toBe(FOOTER);
    expect(footerWithConsumerNotice(`${FOOTER}\n\n${NOTICE}`, NOTICE, false)).toBe(FOOTER);
    expect(footerWithConsumerNotice(NOTICE, NOTICE, false)).toBeNull();
    // A reworded notice is the person's own text: it stays.
    const own = `${FOOTER}\n\nBei Verzug nach 30 Tagen … (§ 286 BGB).`;
    expect(footerWithConsumerNotice(own, NOTICE, false)).toBe(own);
  });
});
