// The badge of a correction. Its own open amount is what is still owed back (R-KOR-05).
import type { InvoiceStatus } from '@billjack/contracts';
import type { Status } from '../../ui/index.ts';
import { correctionText } from './corrections.messages.ts';

export function correctionBadge(status: InvoiceStatus): { status: Status; label?: string } {
  switch (status) {
    case 'draft':
      return { status: 'draft' };
    case 'open':
      return { status: 'open', label: correctionText('statusRefundDue') };
    case 'partially_paid':
      return { status: 'partiallyPaid', label: correctionText('statusPartlyRefunded') };
    case 'paid':
    case 'cancelled':
      return { status: 'paid', label: correctionText('statusSettled') };
  }
}
