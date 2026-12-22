// Sending documents (MAIL-02, MAIL-04): what the dialog starts with, queuing a message, sending
// it again and the delivery log of a document. Nothing is sent inside a request – the message is
// written and a job delivers it (`deliver.ts`). A message records exactly what is sent; the
// sender is copied from the mailbox, so a later change of the mailbox never alters a letter.
import {
  mailEvents,
  type MailCompose,
  type MailComposeBlocker,
  type MailEntity,
  type MailMessage,
  type SendDocumentRequest,
} from '@billjack/contracts';
import { sendDocumentRequestSchema } from '@billjack/contracts';
import { uuidv7 } from '@billjack/db';
import { domainOf, notFound, type Ctx } from '../../kernel/index.ts';
import { getBillingRecipient } from '../contacts/public.ts';
import { mailDocumentOf } from './documents.ts';
import { mailError } from './errors.ts';
import { sendMailJobRef } from './job-ref.ts';
import * as repo from './repo.ts';

export function toMessage(row: repo.MessageWithAuthor): MailMessage {
  return {
    id: row.id,
    entity: { type: row.entityType, id: row.entityId },
    status: row.status,
    fromName: row.fromName,
    fromEmail: row.fromEmail,
    to: row.toAddresses,
    cc: row.ccAddresses,
    bcc: row.bccAddresses,
    subject: row.subject,
    body: row.bodyText,
    attachment: {
      fileId: row.attachmentFileId,
      name: row.attachmentName,
      sizeBytes: row.attachmentSizeBytes,
      sha256: row.attachmentSha256,
    },
    attempts: row.attempts,
    nextAttemptAt: row.nextAttemptAt?.toISOString() ?? null,
    failure:
      row.lastFailureKind === null
        ? null
        : { kind: row.lastFailureKind, detail: row.lastFailureDetail },
    sentAt: row.sentAt?.toISOString() ?? null,
    failedAt: row.failedAt?.toISOString() ?? null,
    archive: row.archiveState,
    messageId: row.messageIdHeader,
    resendOfId: row.resendOfId,
    createdByName: row.createdByName,
    createdAt: row.createdAt.toISOString(),
  };
}

/** The billing recipient of the contact, if the document has one. */
async function recipientOf(ctx: Ctx, contactId: string | null) {
  if (contactId === null) return null;
  try {
    return await getBillingRecipient(ctx, contactId);
  } catch {
    return null;
  }
}

/** `GET /compose` – reads only; the dialog shows it, the person confirms or changes it. */
export async function composeFor(ctx: Ctx, entity: MailEntity): Promise<MailCompose> {
  const document = await mailDocumentOf(ctx, entity);
  const account = await repo.findDefaultAccount(ctx);
  const blockers: MailComposeBlocker[] = [];
  if (!account) blockers.push('no_account');
  else if (account.verifiedAt === null) blockers.push('account_not_verified');
  if (document.pdf === null) blockers.push('not_finalized');

  const recipient = await recipientOf(ctx, document.contactId);
  const texts = await document.compose(recipient?.greeting ?? null);
  const to = recipient?.email ? [recipient.email.toLowerCase()] : [];
  const own = account?.bccSelf ? account.fromEmail : null;
  return {
    entity,
    blockers,
    from: account ? { name: account.fromName, email: account.fromEmail } : null,
    to,
    cc: [],
    bcc: own !== null && !to.includes(own) ? [own] : [],
    subject: texts.subject,
    body: texts.body,
    missingPlaceholders: texts.missing,
    attachment: document.pdf
      ? { name: document.pdf.name, sizeBytes: document.pdf.sizeBytes }
      : null,
  };
}

/**
 * Queues a document for sending (R-RE-10: called by the dialog after the person confirmed it).
 * Needs a tested mailbox and a finalized document with its stored PDF.
 */
export async function sendDocument(
  ctx: Ctx,
  request: SendDocumentRequest,
  resendOfId: string | null = null,
): Promise<MailMessage> {
  const input = sendDocumentRequestSchema.parse(request);
  const account = await repo.findDefaultAccount(ctx);
  if (!account) throw mailError(409, 'MAIL_ACCOUNT_MISSING', 'There is no mailbox yet');
  if (account.verifiedAt === null) {
    throw mailError(409, 'MAIL_ACCOUNT_NOT_VERIFIED', 'Test the mailbox before sending');
  }
  const document = await mailDocumentOf(ctx, input.entity);
  const pdf = document.pdf;
  if (pdf === null) {
    throw mailError(409, 'MAIL_DOCUMENT_NOT_FINALIZED', 'Only finalized documents can be sent');
  }
  // A person confirms every address in the dialog. A token (script, MCP client) has no dialog:
  // it sends only where the contact is on record as recipient, or to the mailbox itself –
  // never to an address of its own choosing (docs/security.md §6).
  if (ctx.actor.kind === 'api_token') {
    const recipient = await recipientOf(ctx, document.contactId);
    const known = new Set(
      [recipient?.email, account.fromEmail]
        .filter((address): address is string => typeof address === 'string')
        .map((address) => address.toLowerCase()),
    );
    const unknown = [...input.to, ...input.cc, ...input.bcc].filter(
      (address) => !known.has(address.toLowerCase()),
    );
    if (unknown.length > 0) {
      throw mailError(
        422,
        'MAIL_RECIPIENT_NOT_ON_RECORD',
        'With a token a document goes only to the e-mail address stored at its contact',
      );
    }
  }

  const id = uuidv7();
  await repo.insertMessage(ctx, {
    id,
    accountId: account.id,
    entityType: input.entity.type,
    entityId: input.entity.id,
    resendOfId,
    fromName: account.fromName,
    fromEmail: account.fromEmail,
    toAddresses: input.to,
    ccAddresses: input.cc,
    bccAddresses: input.bcc,
    subject: input.subject,
    bodyText: input.body,
    attachmentFileId: pdf.id,
    attachmentName: pdf.name,
    attachmentSizeBytes: pdf.sizeBytes,
    attachmentSha256: pdf.sha256,
    messageIdHeader: `<${id}@${domainOf(account.fromEmail)}>`,
  });
  const recipientCount = input.to.length + input.cc.length + input.bcc.length;
  await ctx.emit(
    mailEvents.MailQueued,
    {
      messageId: id,
      entityType: input.entity.type,
      entityId: input.entity.id,
      recipientCount,
      resendOfId,
    },
    {
      entity: { type: input.entity.type, id: input.entity.id },
      summary: `${resendOfId ? 'Erneuter Versand' : 'Versand'} von ${document.number ?? 'Dokument'} an ${String(recipientCount)} Empfänger eingeplant`,
    },
  );
  await ctx.enqueue(sendMailJobRef, { messageId: id }, { singletonKey: `${id}:1` });
  return requireMessage(ctx, id);
}

/** `POST /messages/:id/resend` – a new message with what the old one sent; the old one stays. */
export async function resendMessage(ctx: Ctx, id: string): Promise<MailMessage> {
  const old = await repo.findMessage(ctx, id);
  if (!old) throw notFound('Message');
  if (old.status === 'queued') {
    throw mailError(409, 'MAIL_MESSAGE_PENDING', 'The message is still being sent');
  }
  return sendDocument(
    ctx,
    {
      entity: { type: old.entityType, id: old.entityId },
      to: old.toAddresses,
      cc: old.ccAddresses,
      bcc: old.bccAddresses,
      subject: old.subject,
      body: old.bodyText,
    },
    old.id,
  );
}

export async function requireMessage(ctx: Ctx, id: string): Promise<MailMessage> {
  const row = await repo.findMessageWithAuthor(ctx, id);
  if (!row) throw notFound('Message');
  return toMessage(row);
}

/** `GET /messages` – the delivery log of a document, newest first (MAIL-04). */
export async function listMessagesOf(ctx: Ctx, entity: MailEntity): Promise<MailMessage[]> {
  await mailDocumentOf(ctx, entity);
  const rows = await repo.listMessages(ctx, entity.type, entity.id);
  return rows.map(toMessage);
}
