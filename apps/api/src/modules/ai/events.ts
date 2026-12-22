// What the AI module listens to: a receipt uploaded as a file is read when the workspace has
// switched reading receipts on (RCP-14). Drafts typed by hand or made from a bank line have no file
// and are left alone; drafts read from an e-invoice are already filled from its structured data
// (R-KU-05). A draft made from a mail attachment (`email`) is not read here: the inbox decides –
// only for a sender that is a known contact, and only within the inbox's share of the monthly
// limit (`queueInboxReading` in `public.ts`). Anyone can send a mail.
import { receiptEvents } from '@billjack/contracts';
import type { EventHandler } from '../../kernel/index.ts';
import { onReceiptUploaded } from './extraction.ts';

export const readUploadedReceipt: EventHandler<typeof receiptEvents.ReceiptDraftCreated> = {
  name: 'ai.read_uploaded_receipt',
  event: receiptEvents.ReceiptDraftCreated,
  handle: async (ctx, event) => {
    if (event.payload.source !== 'upload') return;
    await onReceiptUploaded(ctx, event.payload.receiptId);
  },
};
