import { z } from 'zod';
import { idSchema } from '../common.ts';
import { inboxIntervalSchema, inboxItemStateSchema, inboxSenderFilterSchema } from '../inbox.ts';
import { mailFailureKindSchema } from '../mail.ts';
import { defineEvent } from './define.ts';

// Events of the inbox. Only IDs, counts and enumeration values – never a
// sender, a subject, a file name or a folder name.

/** Folders, switch or interval of the inbox were saved. */
export const InboxSettingsSaved = defineEvent(
  'inbox.settings_saved',
  1,
  z.object({
    mailboxId: idSchema,
    created: z.boolean(),
    enabled: z.boolean(),
    folderCount: z.number().int().min(1),
    intervalMinutes: inboxIntervalSchema,
    /** Absent in events written before the sender filter existed. */
    senderFilter: inboxSenderFilterSchema.optional(),
  }),
);

/**
 * A new mail was read and recorded with its attachments. The drafts are made by the inbox's own
 * handler of this event (one step after the other, each repeatable).
 */
export const InboxMessageReceived = defineEvent(
  'inbox.message_received',
  1,
  z.object({
    messageId: idSchema,
    mailboxId: idSchema,
    /** Attachments taken (become drafts). */
    taken: z.number().int().min(0),
    /** Attachments skipped (listed with their reason). */
    skipped: z.number().int().min(0),
  }),
);

/** A read of the mailbox failed – raised when the kind of failure changes, not on every run. */
export const InboxFetchFailed = defineEvent(
  'inbox.fetch_failed',
  1,
  z.object({ mailboxId: idSchema, failure: mailFailureKindSchema }),
);

/** An attachment moved on: draft made, finalized, discarded, or making the draft failed. */
export const InboxItemStateChanged = defineEvent(
  'inbox.item_state_changed',
  1,
  z.object({
    itemId: idSchema,
    messageId: idSchema,
    from: inboxItemStateSchema,
    to: inboxItemStateSchema,
    receiptId: idSchema.nullable(),
  }),
);

/** Somebody confirmed that the bank details an e-invoice names were checked by a second way. */
export const InboxBankDetailsConfirmed = defineEvent(
  'inbox.bank_details_confirmed',
  1,
  z.object({ itemId: idSchema, receiptId: idSchema.nullable() }),
);
