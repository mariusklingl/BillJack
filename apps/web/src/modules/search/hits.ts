// Where a hit leads and what it is called in the palette.
import type { SearchEntityType, SearchHit } from '@billjack/contracts';
import { Banknote, Box, FileText, ReceiptText, Undo2, Users } from 'lucide-react';
import { formatDate, formatMoneySigned, type IconComponent } from '../../ui/index.ts';
import { searchText } from './search.messages.ts';

export const GROUPS: Record<SearchEntityType, { heading: string; icon: IconComponent }> = {
  contact: { heading: searchText('groupContact'), icon: Users },
  product: { heading: searchText('groupProduct'), icon: Box },
  invoice: { heading: searchText('groupInvoice'), icon: FileText },
  correction: { heading: searchText('groupCorrection'), icon: Undo2 },
  receipt: { heading: searchText('groupReceipt'), icon: ReceiptText },
  transaction: { heading: searchText('groupTransaction'), icon: Banknote },
};

export type Target = { readonly to: string; readonly search?: Record<string, string> };

/** Products and bank movements have no page of their own: their list opens with the text. */
export function targetOf(hit: SearchHit): Target {
  switch (hit.entityType) {
    case 'contact':
      return { to: `/contacts/${hit.entityId}` };
    case 'invoice':
      return { to: `/invoices/${hit.entityId}` };
    case 'correction':
      return { to: `/corrections/${hit.entityId}` };
    case 'receipt':
      return { to: `/receipts/${hit.entityId}` };
    case 'product':
      return { to: '/products', search: { q: hit.title } };
    case 'transaction':
      return { to: '/bank', search: { q: hit.title } };
  }
}

/** The quiet second text of a row: subtitle, date and amount, as far as there are. */
export function detailOf(hit: SearchHit): string {
  return [
    hit.subtitle,
    hit.date ? formatDate(hit.date) : null,
    hit.amountCents === null
      ? null
      : formatMoneySigned(
          hit.amountCents,
          'EUR',
          hit.entityType === 'transaction' ? 'always' : 'auto',
        ),
  ]
    .filter((part): part is string => part !== null && part !== '')
    .join(' · ');
}
