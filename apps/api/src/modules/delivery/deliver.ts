// Delivering one queued message (the job `delivery.send_mail`). The message row is locked for the
// whole attempt, so two workers never send it twice; a message that is no longer queued is left
// alone. Attached are exactly the bytes of the stored document – checked against the hash written
// when the message was queued (R-RE-05). Failed attempts are retried with growing pauses, at most
// five times; a permanent refusal (wrong password, refused recipient) ends at once. A sent
// message marks the document as sent (R-RE-09) and is filed in the sent folder when IMAP is set
// up – a filing failure never makes the delivery fail.
//
// The attempt runs inside the job's transaction. If the commit after a successful hand-over failed,
// the job would run again and send the message a second time – with the same `Message-ID`, which
// mail programs show as one message. That window is a single commit long.
import { createHash } from 'node:crypto';
import {
  MAX_MAIL_ATTEMPTS,
  mailEvents,
  type MailArchiveState,
  type MailFailure,
} from '@billjack/contracts';
import { composeMessage, domainOf, MailTransportError, type Ctx } from '../../kernel/index.ts';
import { imapServerOf, smtpServerOf } from './account.ts';
import type { DeliveryDeps } from './deps.ts';
import { markDocumentSent, readAttachment } from './documents.ts';
import { sendMailJobRef } from './job-ref.ts';
import * as repo from './repo.ts';

/** Pause before attempt 2, 3, …, 6 (in minutes). */
export const RETRY_DELAYS_MINUTES = [1, 5, 15, 60, 240] as const;

const MINUTE_MS = 60_000;

/** R-GOBD-04: business letters are kept 6 years from the end of the year they were sent in. */
export function letterRetainUntil(sentOn: string): string {
  return `${String(Number(sentOn.slice(0, 4)) + 6)}-12-31`;
}

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

type Outcome =
  | { readonly ok: true; readonly archive: MailArchiveState }
  | { readonly ok: false; readonly error: MailTransportError };

async function attempt(ctx: Ctx, deps: DeliveryDeps, row: repo.MessageRow): Promise<Outcome> {
  const account = await repo.findAccount(ctx, row.accountId);
  if (!account) return { ok: false, error: new MailTransportError('not_available', null, true) };

  const pdf = await readAttachment(ctx, { type: row.entityType, id: row.entityId });
  if (
    pdf === null ||
    pdf.ref.id !== row.attachmentFileId ||
    sha256(pdf.bytes) !== row.attachmentSha256
  ) {
    return { ok: false, error: new MailTransportError('attachment_changed', null, true) };
  }
  const bytes = pdf.bytes;

  try {
    const smtp = await smtpServerOf(ctx, account);
    const composed = await composeMessage({
      from: { name: row.fromName, email: row.fromEmail },
      to: row.toAddresses,
      cc: row.ccAddresses,
      bcc: row.bccAddresses,
      subject: row.subject,
      text: row.bodyText,
      attachments: [{ name: row.attachmentName, mime: 'application/pdf', bytes }],
      messageId: row.messageIdHeader,
      date: ctx.clock.now(),
    });
    await deps.transport.send(smtp, domainOf(row.fromEmail), {
      raw: composed.raw,
      from: composed.envelope.from,
      to: composed.envelope.to,
    });

    let archive: MailArchiveState = 'skipped';
    try {
      const imap = await imapServerOf(ctx, account);
      if (imap) {
        await deps.transport.appendSent(imap.server, imap.folder, composed.raw, ctx.clock.now());
        archive = 'stored';
      }
    } catch {
      archive = 'failed';
    }
    return { ok: true, archive };
  } catch (error) {
    if (error instanceof MailTransportError) return { ok: false, error };
    // Anything else (a bug, a broken message) is not worth repeating either.
    return { ok: false, error: new MailTransportError('unknown', null, true) };
  }
}

/**
 * One attempt for one message. Returns what became of it; does nothing for a message that is
 * not queued (already sent, failed, or unknown in this workspace).
 */
export async function deliverMessage(
  ctx: Ctx,
  deps: DeliveryDeps,
  messageId: string,
): Promise<'sent' | 'retry' | 'failed' | 'skipped'> {
  const row = await repo.findMessage(ctx, messageId, { lock: true });
  if (!row || row.status !== 'queued') return 'skipped';

  const attempts = row.attempts + 1;
  const outcome = await attempt(ctx, deps, row);
  const now = ctx.clock.now();
  const entity = { type: row.entityType, id: row.entityId };
  const base = { messageId: row.id, entityType: row.entityType, entityId: row.entityId };

  if (outcome.ok) {
    await repo.markSent(ctx, row.id, {
      attempts,
      sentAt: now,
      archive: outcome.archive,
      retainUntil: letterRetainUntil(ctx.clock.today()),
    });
    await markDocumentSent(ctx, { type: row.entityType, id: row.entityId }, now);
    await ctx.emit(
      mailEvents.MailSent,
      { ...base, attempts, archive: outcome.archive },
      { entity, summary: 'Dokument per E-Mail versendet' },
    );
    return 'sent';
  }

  const failure: MailFailure = outcome.error.toFailure();
  if (outcome.error.permanent || attempts >= MAX_MAIL_ATTEMPTS) {
    await repo.markFailed(ctx, row.id, {
      attempts,
      failedAt: now,
      kind: failure.kind,
      detail: failure.detail,
    });
    await ctx.emit(
      mailEvents.MailFailed,
      { ...base, attempts, failure: failure.kind },
      { entity, summary: 'Versand per E-Mail fehlgeschlagen' },
    );
    return 'failed';
  }

  const delay = RETRY_DELAYS_MINUTES[attempts - 1] ?? RETRY_DELAYS_MINUTES.at(-1) ?? 60;
  const nextAttemptAt = new Date(now.getTime() + delay * MINUTE_MS);
  await repo.scheduleRetry(ctx, row.id, {
    attempts,
    nextAttemptAt,
    kind: failure.kind,
    detail: failure.detail,
  });
  await ctx.emit(
    mailEvents.MailRetryScheduled,
    { ...base, attempts, failure: failure.kind, nextAttemptAt: nextAttemptAt.toISOString() },
    { entity, summary: 'Versand per E-Mail wird wiederholt' },
  );
  await ctx.enqueue(
    sendMailJobRef,
    { messageId: row.id },
    { startAfter: nextAttemptAt, singletonKey: `${row.id}:${String(attempts + 1)}` },
  );
  return 'retry';
}
