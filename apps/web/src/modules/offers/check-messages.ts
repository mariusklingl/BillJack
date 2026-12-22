// What a finding of the offer check says on screen (Du-form). Codes, never server texts.
import type { OfferCheckFinding } from '@billjack/contracts';
import { offerText } from './offers.messages.ts';

export function findingText(finding: OfferCheckFinding): string {
  switch (finding.code) {
    case 'company_incomplete':
      return offerText('findingCompanyIncomplete');
    case 'tax_regime_not_supported':
      return offerText('findingTaxRegime');
    case 'contact_missing':
      return offerText('findingContact');
    case 'recipient_name_missing':
      return offerText('findingRecipientName');
    case 'recipient_address_missing':
      return offerText('findingRecipientAddress');
    case 'recipient_country_missing':
      return offerText('findingRecipientCountry');
    case 'recipient_vat_id_missing':
      return offerText('findingRecipientVatId');
    case 'place_of_supply_mismatch':
      return offerText('findingPlace');
    case 'offer_date_missing':
      return offerText('findingOfferDate');
    case 'valid_until_missing':
      return offerText('findingValidUntil');
    case 'valid_until_before_offer_date':
      return offerText('findingValidUntilBefore');
    case 'subject_missing':
      return offerText('findingSubject');
    case 'items_missing':
      return offerText('findingItems');
    case 'item_name_missing':
      return offerText('findingItemName');
    case 'item_quantity_invalid':
      return offerText('findingItemQuantity');
    case 'discount_too_large':
      return offerText('findingDiscount');
    case 'total_negative':
      return offerText('findingTotalNegative');
    case 'tax_statement_in_text':
      return offerText('findingTaxStatement');
    case 'unknown_placeholder':
      return offerText('findingPlaceholder', { excerpt: finding.detail?.excerpt ?? '' });
  }
}
