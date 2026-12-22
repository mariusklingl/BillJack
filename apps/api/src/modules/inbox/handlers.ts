// What the inbox listens to: its own `inbox.message_received` (make the drafts – one handler run
// per mail, repeatable), the receipts it made drafts of (finalized, discarded) and an automatic
// reading by the AI that did not happen (the entry shows why).
import { aiEvents, inboxEvents, receiptEvents } from '@billjack/contracts';
import type { EventHandler } from '../../kernel/index.ts';
import { automaticReadingSkipped, draftAttachmentsOf, followReceipt } from './drafts.ts';

export const draftAttachments: EventHandler<typeof inboxEvents.InboxMessageReceived> = {
  name: 'inbox.draft_attachments',
  event: inboxEvents.InboxMessageReceived,
  handle: async (ctx, event) => {
    if (event.payload.taken === 0) return;
    await draftAttachmentsOf(ctx, event.payload.messageId);
  },
};

export const followFinalized: EventHandler<typeof receiptEvents.ReceiptFinalized> = {
  name: 'inbox.follow_finalized_receipt',
  event: receiptEvents.ReceiptFinalized,
  handle: (ctx, event) => followReceipt(ctx, event.payload.receiptId, 'finalized'),
};

export const followDiscarded: EventHandler<typeof receiptEvents.ReceiptDraftDiscarded> = {
  name: 'inbox.follow_discarded_draft',
  event: receiptEvents.ReceiptDraftDiscarded,
  handle: (ctx, event) => followReceipt(ctx, event.payload.receiptId, 'discarded'),
};

export const followSkippedReading: EventHandler<typeof aiEvents.AiAutomaticReadingSkipped> = {
  name: 'inbox.follow_skipped_reading',
  event: aiEvents.AiAutomaticReadingSkipped,
  handle: (ctx, event) =>
    automaticReadingSkipped(ctx, event.payload.receiptId, event.payload.reason),
};
