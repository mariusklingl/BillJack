// What a finding of the correction check means, in the words of the screen.
import type { CorrectionCheckFinding } from '@billjack/contracts';
import { correctionText } from './corrections.messages.ts';

const KEY = {
  company_incomplete: 'findingCompanyIncomplete',
  recipient_address_missing: 'findingRecipientAddressMissing',
  reason_missing: 'findingReasonMissing',
  invoice_date_missing: 'findingDateMissing',
  invoice_date_before_invoice: 'findingDateBeforeInvoice',
  items_missing: 'findingItemsMissing',
  item_unknown: 'findingItemUnknown',
  item_duplicate: 'findingItemDuplicate',
  item_not_correctable: 'findingItemNotCorrectable',
  item_quantity_exceeded: 'findingQuantityExceeded',
  item_price_exceeded: 'findingPriceExceeded',
  item_already_credited: 'findingAlreadyCredited',
  total_exceeded: 'findingTotalExceeded',
  tax_statement_in_text: 'findingTaxStatement',
  unknown_placeholder: 'findingUnknownPlaceholder',
} as const satisfies Record<CorrectionCheckFinding['code'], string>;

export function findingText(finding: CorrectionCheckFinding): string {
  return correctionText(KEY[finding.code], { excerpt: finding.detail?.excerpt ?? '' });
}
