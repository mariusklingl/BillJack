// Errors of the inbox module: stable codes from `INBOX_ERROR_CODES` (contracts).
import type { InboxItemState } from '@billjack/contracts';
import { AppError } from '../../kernel/index.ts';

/** 409 – the mailbox of the workspace has no IMAP access. */
export const imapMissing = (): AppError =>
  new AppError(409, 'INBOX_IMAP_MISSING', 'The mailbox has no IMAP access');

/** 409 – the inbox is switched off or not set up. */
export const inboxDisabled = (): AppError =>
  new AppError(409, 'INBOX_DISABLED', 'The inbox is switched off');

/** 409 – the item cannot be discarded in its state. */
export const itemStateConflict = (state: InboxItemState): AppError =>
  new AppError(409, 'INBOX_ITEM_STATE_CONFLICT', 'The item cannot be discarded in its state', {
    state,
  });

/** 409 – the entry carries no warning about its bank details. */
export const noBankCheck = (): AppError =>
  new AppError(409, 'INBOX_NO_BANK_CHECK', 'The entry carries no warning about bank details');
