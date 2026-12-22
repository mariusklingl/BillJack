// The sheet of a finalized offer for the screen, from the stored values only: the frozen sender,
// the resolved texts and the amounts as finalizing wrote them – nothing is calculated again. The
// stored PDF stays the document; this is how it looks.
import type { DocumentSnapshot, Offer } from '@billjack/contracts';
import { documentNotices } from '@billjack/domain';

export function documentSnapshotOfOffer(offer: Offer): DocumentSnapshot | null {
  if (offer.finalizedAt === null || offer.number === null || offer.issuer === null) return null;
  const { taxStatus: _taxStatus, ...issuer } = offer.issuer;
  return {
    kind: 'invoice',
    number: offer.number,
    correction: null,
    issuer,
    recipient: offer.recipient ?? {
      name: '',
      contactPerson: null,
      addressLines: [],
      country: null,
      vatId: null,
      number: null,
    },
    invoiceDate: offer.offerDate,
    service: null,
    dueDate: null,
    paymentTermDays: null,
    reference: offer.reference,
    subject: offer.subject ?? '',
    headerText: offer.headerTextResolved ?? '',
    footerText: offer.footerTextResolved ?? '',
    items: offer.items.map((item) => ({
      position: item.position,
      name: item.name,
      description: item.description,
      quantityMilli: item.quantityMilli,
      unit: item.unit,
      unitPriceCents: item.unitPriceCents,
      discount: item.discount,
      discountCents: item.discountCents,
      taxCode: item.taxCode,
      taxRateBp: item.taxRateBp,
      netCents: item.netCents,
      taxCents: item.taxCents,
      grossCents: item.grossCents,
    })),
    subtotalCents: offer.subtotalCents,
    totalDiscount: offer.totalDiscount,
    totalDiscountCents: offer.totalDiscountCents,
    netCents: offer.netCents,
    taxCents: offer.taxCents,
    grossCents: offer.grossCents,
    currency: 'EUR',
    taxMode: offer.taxMode,
    placeOfSupply: offer.placeOfSupply,
    notices: documentNotices(offer.taxMode, issuer, offer.placeOfSupply),
  };
}
