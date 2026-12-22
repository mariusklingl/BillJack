// What other modules may use from delivery: queue a document for sending (recurring invoices
// with the stage "finalize and send", 4.1), ask whether automatic sending is possible (R-ABO-04)
// and read the delivery log of a document.
import type { MailEntity, MailMessage, SendDocumentRequest } from '@billjack/contracts';
import type { Ctx, MailServer } from '../../kernel/index.ts';
import { getBillingRecipient } from '../contacts/public.ts';
import { imapServerOf } from './account.ts';
import { listMessagesOf, sendDocument as queueDocument } from './messages.ts';
import * as repo from './repo.ts';

/**
 * Queues a finalized document for sending from the workspace's mailbox. The caller is
 * responsible for the recipients (docs/security.md §6: confirmed in the dialog, or the
 * billing e-mail of the contact). Errors: `MAIL_ACCOUNT_MISSING`, `MAIL_ACCOUNT_NOT_VERIFIED`,
 * `MAIL_DOCUMENT_NOT_FINALIZED`, `NOT_FOUND`, `VALIDATION_FAILED`.
 */
export function sendDocument(ctx: Ctx, request: SendDocumentRequest): Promise<MailMessage> {
  return queueDocument(ctx, request);
}

/**
 * R-ABO-04: true when the mailbox passed its last test **and** the contact has a billing e-mail.
 * Unknown contacts answer `false`.
 */
export async function canAutoSend(ctx: Ctx, contactId: string): Promise<boolean> {
  const account = await repo.findDefaultAccount(ctx);
  if (!account || account.verifiedAt === null) return false;
  try {
    const recipient = await getBillingRecipient(ctx, contactId);
    return recipient.email !== null && recipient.email.trim() !== '';
  } catch {
    return false;
  }
}

/** The delivery log of a document, newest first; `NOT_FOUND` for an unknown document. */
export function listMessages(ctx: Ctx, entity: MailEntity): Promise<MailMessage[]> {
  return listMessagesOf(ctx, entity);
}

export interface FailedMessage {
  readonly id: string;
  readonly entity: MailEntity;
  readonly failedAt: string | null;
}

/**
 * Messages that could not be delivered and were not sent again since, newest first, at most
 * `limit` (default 50) – for the worklist. No texts, no addresses.
 */
export async function listFailedMessages(ctx: Ctx, limit = 50): Promise<FailedMessage[]> {
  const rows = await repo.listFailedWithoutResend(ctx, Math.min(Math.max(limit, 1), 200));
  return rows.map((row) => ({
    id: row.id,
    entity: { type: row.entityType, id: row.entityId },
    failedAt: row.failedAt?.toISOString() ?? null,
  }));
}

// ── reading the mailbox ─────────────────────────────────────────────────

export interface InboxAccount {
  /** The mailbox (mail account) of the workspace. */
  readonly accountId: string;
  /** IMAP is set up – with server, user name and password. */
  readonly imapAvailable: boolean;
}

/** The workspace's mailbox as far as the inbox needs to know it; `null` while none is set up. */
export async function getInboxAccount(ctx: Ctx): Promise<InboxAccount | null> {
  const row = await repo.findDefaultAccount(ctx);
  if (!row) return null;
  return {
    accountId: row.id,
    imapAvailable:
      row.imapHost !== null &&
      row.imapPort !== null &&
      row.imapSecurity !== null &&
      row.imapUsername !== null &&
      row.imapSecretEnc !== null &&
      row.imapKeyVersion !== null &&
      row.sentFolder !== null,
  };
}

/**
 * The IMAP server of the mailbox with its opened password – for the inbox (MAIL-08), which only
 * reads with it. `null` without mailbox or IMAP, or when `accountId` is no longer the mailbox.
 * The password stays in memory of the caller: never in logs, events, answers or errors. An
 * unreadable password → `MailTransportError` `secret_unreadable`.
 */
export async function getInboxServer(
  ctx: Ctx,
  accountId: string,
): Promise<{ readonly accountId: string; readonly server: MailServer } | null> {
  const row = await repo.findDefaultAccount(ctx);
  if (!row || row.id !== accountId) return null;
  const imap = await imapServerOf(ctx, row);
  return imap ? { accountId: row.id, server: imap.server } : null;
}
