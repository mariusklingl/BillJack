// The status of an offer as a badge: the fixed statuses of the UI library, with the offer's words.
import type { OfferStatus } from '@billjack/contracts';
import type { Status } from '../../ui/index.ts';
import { offerText } from './offers.messages.ts';

export function offerBadge(offer: { status: OfferStatus; isExpired: boolean }): {
  status: Status;
  text: string;
} {
  if (offer.status === 'open' && offer.isExpired) {
    return { status: 'overdue', text: offerText('statusExpired') };
  }
  switch (offer.status) {
    case 'draft':
      return { status: 'draft', text: offerText('statusDraft') };
    case 'open':
      return { status: 'open', text: offerText('statusOpen') };
    case 'accepted':
      return { status: 'paid', text: offerText('statusAccepted') };
    case 'rejected':
      return { status: 'cancelled', text: offerText('statusRejected') };
    case 'superseded':
      return { status: 'cancelled', text: offerText('statusSuperseded') };
  }
}
