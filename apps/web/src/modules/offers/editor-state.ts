// The form of an offer: the invoice editor's own form state (so recipient, texts, items and
// discounts behave exactly as there) – its invoice date is the offer date – plus the last valid
// day. Amounts are never calculated here: `@billjack/domain` does.
import type { Offer, OfferDraftContent } from '@billjack/contracts';
import {
  invoiceContentOf,
  newItemKey,
  percentText,
  quantityText,
  type DiscountDraft,
  type FieldErrors,
  type InvoiceFormState,
} from '../invoices/public.ts';

export type OfferForm = {
  /** The invoice form; `invoiceDate` holds the offer date, the service and payment fields stay unused. */
  readonly invoice: InvoiceFormState;
  readonly validUntil: string | null;
};

const discountDraft = (value: Offer['totalDiscount']): DiscountDraft =>
  value === null
    ? null
    : value.type === 'percent'
      ? { kind: 'percent', text: percentText(value.basisPoints) }
      : { kind: 'amount', cents: value.cents };

export function formOfOffer(offer: Offer): OfferForm {
  return {
    invoice: {
      contactId: offer.contactId,
      recipient: offer.recipient,
      placeOfSupply: offer.placeOfSupply,
      invoiceDate: offer.offerDate,
      serviceKind: 'date',
      serviceDate: null,
      servicePeriodStart: null,
      servicePeriodEnd: null,
      paymentTerm: '',
      reference: offer.reference ?? '',
      subject: offer.subject ?? '',
      headerText: offer.headerText ?? '',
      footerText: offer.footerText ?? '',
      items: offer.items.map((item) => ({
        key: newItemKey(),
        productId: item.productId,
        name: item.name,
        description: item.description ?? '',
        quantity: quantityText(item.quantityMilli),
        unit: item.unit ?? '',
        unitPriceCents: item.unitPriceCents,
        discount: discountDraft(item.discount),
      })),
      totalDiscount: discountDraft(offer.totalDiscount),
    },
    validUntil: offer.validUntil,
  };
}

/**
 * The content of the contract and the fields that cannot be read yet. With errors the content is
 * still good enough for the preview, but it is not saved.
 */
export function offerContentOf(form: OfferForm): {
  content: OfferDraftContent;
  errors: FieldErrors;
} {
  const { content, errors } = invoiceContentOf({ ...form.invoice, paymentTerm: '' });
  return {
    content: {
      contactId: content.contactId,
      recipient: content.recipient,
      placeOfSupply: content.placeOfSupply,
      offerDate: content.invoiceDate,
      validUntil: form.validUntil,
      reference: content.reference,
      subject: content.subject,
      headerText: content.headerText,
      footerText: content.footerText,
      items: content.items,
      totalDiscount: content.totalDiscount,
    },
    errors,
  };
}
