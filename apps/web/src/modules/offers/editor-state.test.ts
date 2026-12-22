import { describe, expect, it } from 'vitest';
import { formOfOffer, offerContentOf } from './editor-state.ts';
import { sampleOffer } from './offers-test-kit.tsx';

describe('offer form', () => {
  it('turns an offer into the form and back without loss', () => {
    const offer = sampleOffer();
    const { content, errors } = offerContentOf(formOfOffer(offer));
    expect(errors).toEqual({});
    expect(content).toEqual({
      contactId: offer.contactId,
      recipient: offer.recipient,
      placeOfSupply: offer.placeOfSupply,
      offerDate: offer.offerDate,
      validUntil: offer.validUntil,
      reference: offer.reference,
      subject: offer.subject,
      headerText: offer.headerText,
      footerText: offer.footerText,
      items: [
        {
          productId: null,
          name: 'Relaunch der Website',
          description: null,
          quantityMilli: 12_000,
          unit: 'Std.',
          unitPriceCents: 8500,
          discount: null,
        },
      ],
      totalDiscount: null,
    });
  });

  it('names an unreadable quantity at its path', () => {
    const form = formOfOffer(sampleOffer());
    const broken = {
      ...form,
      invoice: {
        ...form.invoice,
        items: form.invoice.items.map((item) => ({ ...item, quantity: '1.5' })),
      },
    };
    expect(Object.keys(offerContentOf(broken).errors)).toEqual(['items.0.quantityMilli']);
  });
});
