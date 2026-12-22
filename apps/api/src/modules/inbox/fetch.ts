// The run that reads the mailbox (MAIL-08), in steps: no transaction is open while BillJack talks
// to the IMAP server (`workspace_steps` job). 1. decide whether a run is due and take the
// credentials; 2. read every folder (network); 3. record each new mail with its attachments in
// its own step – a mail recorded before is skipped by the unique indexes, so a repeated run makes
// nothing twice; 4. move the folder cursors on; 5. note how it went. The drafts are made by the
// handler of `inbox.message_received` (`drafts.ts`).
//
// Against floods: the sender filter (`known_contacts`) records a mail of a
// sender that is no contact without its attachments, only domain and short subject. And per run
// and sender address at most `INBOX_MAX_ITEMS_PER_SENDER_PER_RUN` new entries – the first mail of a
// sender always. A mail over that limit is not recorded and stays in the mailbox; the folder
// cursor still moves on (mails of other senders are never held up), and `retry_from_uid` notes the
// lowest such UID. Every later run reads the folder a second time from there – after the regular
// read, with what is left of its download budget – until nothing waits; mails recorded meanwhile
// are recognised and neither recorded nor counted again. A mail is never skipped for good, and a
// flood drains at one mail per sender and run, at the interval of the inbox (waiting mails do not
// make the next run follow at once).
import { createHash } from 'node:crypto';
import {
  INBOX_FILTERED_SUBJECT_MAX,
  INBOX_MAX_ITEMS_PER_SENDER_PER_RUN,
  inboxEvents,
  RECEIPT_E_INVOICE_MIME_TYPE,
  RECEIPT_FILE_MIME_TYPES,
  type InboxSkipReason,
} from '@billjack/contracts';
import {
  AppError,
  files,
  MailTransportError,
  type Ctx,
  type FolderCursor,
  type FolderResult,
  type InboundAttachment,
  type InboundMail,
  type MailServer,
  type WorkspaceSteps,
  type WorkspaceStepsJob,
} from '../../kernel/index.ts';
import { findContactIdsByEmail } from '../contacts/public.ts';
import { getInboxAccount, getInboxServer } from '../delivery/public.ts';
import type { InboxDeps } from './deps.ts';
import { draftAttachmentsOf } from './drafts.ts';
import { fetchJobRef, fetchSingletonKey, type FetchJobData } from './job-ref.ts';
import * as repo from './repo.ts';

/** What the kernel may accept as the file of a mail attachment – decided from the content. */
const INBOX_FILE_TYPES: readonly string[] = [
  ...RECEIPT_FILE_MIME_TYPES,
  RECEIPT_E_INVOICE_MIME_TYPE,
];

/** A run counts as due this much before its interval is over (cron ticks are not exact). */
const DUE_TOLERANCE_MS = 60_000;

/** Attachments still waiting this long are tried again by the next run. */
const RETRY_AFTER_MS = 10 * 60_000;
const RETRY_MESSAGES_PER_RUN = 10;

interface FolderPlan {
  readonly folder: string;
  readonly cursor: FolderCursor | null;
  /** The lowest UID held back by the limit per sender (same UIDVALIDITY); `null`: none. */
  readonly retryFromUid: number | null;
}

interface Plan {
  readonly mailboxId: string;
  readonly server: MailServer;
  readonly serverKey: string;
  readonly senderFilter: repo.MailboxRow['senderFilter'];
  readonly folders: readonly FolderPlan[];
}

/** What became of one mail of a run. */
type MailOutcome = 'recorded' | 'known' | 'filtered' | 'deferred';

/** Counts of one run: new entries per sender address, and what was held back. */
interface RunState {
  readonly perSender: Map<string, number>;
  filtered: number;
  deferred: Set<string>;
}

const senderKeyOf = (address: string | null): string => address?.trim().toLowerCase() ?? '';

/** The domain of an address, lower case; `null` without a usable one. */
function domainOfAddress(address: string | null): string | null {
  if (address === null) return null;
  const at = address.lastIndexOf('@');
  const domain =
    at < 0
      ? ''
      : address
          .slice(at + 1)
          .trim()
          .toLowerCase();
  return domain.length >= 1 && domain.length <= 253 && !/[\s@\p{Cc}]/u.test(domain) ? domain : null;
}

/** Another host, port or user name is another mailbox: its folders start anew. */
const serverKeyOf = (server: MailServer): string =>
  createHash('sha256')
    .update(`${server.host.toLowerCase()}\n${String(server.port)}\n${server.username}`)
    .digest('hex');

function isDue(row: repo.MailboxRow, data: FetchJobData, now: Date): boolean {
  if (data.manual === true || data.more === true || row.fetchRequestedAt !== null) return true;
  if (row.lastFetchAt === null) return true;
  const elapsed = now.getTime() - row.lastFetchAt.getTime();
  return elapsed >= row.intervalMinutes * 60_000 - DUE_TOLERANCE_MS;
}

async function recordFailure(
  ctx: Ctx,
  mailboxId: string,
  failure: MailTransportError,
): Promise<void> {
  const row = await repo.findMailboxById(ctx, mailboxId, { lock: true });
  if (!row) return;
  await repo.updateMailbox(ctx, row.id, {
    lastFailureKind: failure.kind,
    lastFailureDetail: failure.detail,
    fetchRequestedAt: null,
  });
  if (row.lastFailureKind !== failure.kind) {
    await ctx.emit(
      inboxEvents.InboxFetchFailed,
      { mailboxId: row.id, failure: failure.kind },
      { entity: { type: 'inbound_mailbox', id: row.id }, summary: 'Posteingang nicht abrufbar' },
    );
  }
}

/** Step 1: is a run due? Then note its start and hand out what the read needs. */
async function prepare(ctx: Ctx, data: FetchJobData): Promise<Plan | null> {
  const account = await getInboxAccount(ctx);
  if (!account) return null;
  const row = await repo.findMailbox(ctx, account.accountId, { lock: true });
  if (!row) return null;
  if (!row.enabled || !account.imapAvailable) {
    if (row.fetchRequestedAt !== null) {
      await repo.updateMailbox(ctx, row.id, { fetchRequestedAt: null });
    }
    return null;
  }
  const now = ctx.clock.now();
  if (!isDue(row, data, now)) return null;
  await repo.updateMailbox(ctx, row.id, { lastFetchAt: now });

  let found;
  try {
    found = await getInboxServer(ctx, account.accountId);
  } catch (error) {
    if (!(error instanceof MailTransportError)) throw error;
    await recordFailure(ctx, row.id, error);
    return null;
  }
  if (!found) return null;
  const serverKey = serverKeyOf(found.server);
  const cursors = new Map(
    (await repo.listCursors(ctx, row.id)).map((cursor) => [cursor.folder, cursor]),
  );
  return {
    mailboxId: row.id,
    server: found.server,
    serverKey,
    senderFilter: row.senderFilter,
    folders: row.folders.map((folder) => {
      const cursor = cursors.get(folder);
      const same = cursor && cursor.serverKey === serverKey;
      return {
        folder,
        cursor: same ? { uidValidity: cursor.uidValidity, lastUid: cursor.lastUid } : null,
        retryFromUid: same ? cursor.retryFromUid : null,
      };
    }),
  };
}

async function storeAttachment(
  ctx: Ctx,
  attachment: InboundAttachment,
): Promise<repo.AttachmentInsert> {
  const base = {
    position: attachment.position,
    fileName: attachment.name,
    declaredType: attachment.declaredType,
    sizeBytes: attachment.size,
  };
  const skipped = (reason: InboxSkipReason): repo.AttachmentInsert => ({
    ...base,
    state: 'skipped',
    skipReason: reason,
    fileId: null,
  });
  if (attachment.bytes === null) return skipped(attachment.skip ?? 'empty');
  try {
    // The kernel decides what the file is, from its content – never from name or declared type.
    const file = await files.store(ctx, {
      bytes: attachment.bytes,
      originalName: attachment.name,
      allowedMimeTypes: INBOX_FILE_TYPES,
    });
    return { ...base, state: 'pending', skipReason: null, fileId: file.id };
  } catch (error) {
    if (error instanceof AppError && error.code === 'UNSUPPORTED_FILE_TYPE') {
      return skipped('content_not_allowed');
    }
    if (error instanceof AppError && error.code === 'PAYLOAD_TOO_LARGE') {
      return skipped('too_large');
    }
    throw error;
  }
}

/**
 * Step 3: one mail with its attachments – or nothing, when it was recorded before; held back by
 * the sender filter (recorded without attachments) or by the limit per sender (not recorded).
 */
async function storeMail(
  ctx: Ctx,
  plan: Plan,
  result: FolderResult,
  mail: InboundMail,
  run: RunState,
): Promise<MailOutcome> {
  const position = {
    mailboxId: plan.mailboxId,
    folder: result.folder,
    uidValidity: result.uidValidity,
    uid: mail.uid,
    messageIdHeader: mail.messageId,
  };
  if (await repo.messageRecorded(ctx, position)) return 'known';

  // Known sender: the whole address is stored at a contact. A filter against floods, no proof –
  // the address can be forged.
  const contactIds = mail.fromAddress ? await findContactIdsByEmail(ctx, mail.fromAddress) : [];
  const senderKnown = contactIds.length > 0;
  const senderDomain = domainOfAddress(mail.fromAddress);

  if (plan.senderFilter === 'known_contacts' && !senderKnown) {
    // Recorded, so it is neither read nor counted again – but nothing of it is kept beyond the
    // domain and a short subject, and none of its attachments.
    await repo.insertMessage(ctx, {
      ...position,
      fromAddress: null,
      subject: mail.subject?.slice(0, INBOX_FILTERED_SUBJECT_MAX) ?? null,
      sentAt: mail.sentAt,
      receivedAt: ctx.clock.now(),
      disposition: 'filtered',
      senderDomain,
      senderKnown: false,
      senderContactId: null,
    });
    return 'filtered';
  }

  const sender = senderKeyOf(mail.fromAddress);
  const takenBefore = run.perSender.get(sender) ?? 0;
  const entries = mail.attachments.length;
  if (takenBefore > 0 && takenBefore + entries > INBOX_MAX_ITEMS_PER_SENDER_PER_RUN) {
    return 'deferred';
  }

  const messageId = await repo.insertMessage(ctx, {
    ...position,
    fromAddress: mail.fromAddress,
    subject: mail.subject,
    sentAt: mail.sentAt,
    receivedAt: ctx.clock.now(),
    senderDomain,
    senderKnown,
    senderContactId: contactIds.length === 1 ? (contactIds[0] ?? null) : null,
  });
  if (messageId === null) return 'known';
  run.perSender.set(sender, takenBefore + Math.max(entries, 1));
  const attachments: repo.AttachmentInsert[] = [];
  for (const attachment of mail.attachments) {
    attachments.push(await storeAttachment(ctx, attachment));
  }
  await repo.insertAttachments(ctx, messageId, attachments);
  const taken = attachments.filter((attachment) => attachment.state === 'pending').length;
  await ctx.emit(
    inboxEvents.InboxMessageReceived,
    {
      messageId,
      mailboxId: plan.mailboxId,
      taken,
      skipped: attachments.length - taken,
    },
    {
      entity: { type: 'inbound_message', id: messageId },
      summary:
        attachments.length === 1
          ? 'E-Mail mit 1 Anhang eingelesen'
          : `E-Mail mit ${String(attachments.length)} Anhängen eingelesen`,
    },
  );
  return 'recorded';
}

/** Step 5: the run went through; more waiting → the next run follows at once. */
async function recordSuccess(
  ctx: Ctx,
  mailboxId: string,
  more: boolean,
  run: RunState,
): Promise<void> {
  const row = await repo.findMailboxById(ctx, mailboxId, { lock: true });
  if (!row) return;
  await repo.updateMailbox(ctx, row.id, {
    lastSuccessAt: ctx.clock.now(),
    lastFailureKind: null,
    lastFailureDetail: null,
    fetchRequestedAt: null,
    lastRunFiltered: run.filtered,
    lastRunDeferred: run.deferred.size,
  });
  if (more) {
    await ctx.enqueue(
      fetchJobRef,
      { more: true },
      { singletonKey: `${fetchSingletonKey(ctx.workspaceId)}:more` },
    );
  }
}

/** Attachments whose draft could not be made earlier are tried again. */
async function retryOpenWork(ctx: Ctx): Promise<void> {
  const before = new Date(ctx.clock.now().getTime() - RETRY_AFTER_MS);
  for (const messageId of await repo.messagesWithOpenWork(ctx, before, RETRY_MESSAGES_PER_RUN)) {
    await draftAttachmentsOf(ctx, messageId);
  }
}

export async function runFetch(
  steps: WorkspaceSteps,
  deps: InboxDeps,
  data: FetchJobData,
): Promise<void> {
  const plan = await steps.step((ctx) => prepare(ctx, data));
  if (!plan) return;

  // Every folder from its cursor, then – with what is left of the download budget – the folders
  // with held-back mails a second time from the lowest of them.
  const reads = [
    ...plan.folders.map(({ folder, cursor }) => ({ folder, cursor })),
    ...plan.folders.flatMap(({ folder, cursor, retryFromUid }) =>
      cursor !== null && retryFromUid !== null
        ? [{ folder, cursor: { uidValidity: cursor.uidValidity, lastUid: retryFromUid - 1 } }]
        : [],
    ),
  ];
  let results: FolderResult[];
  try {
    // The network – outside of any transaction.
    results = await deps.inbox.read(plan.server, reads);
  } catch (error) {
    const failure =
      error instanceof MailTransportError ? error : new MailTransportError('unknown', null, false);
    await steps.step((ctx) => recordFailure(ctx, plan.mailboxId, failure));
    return;
  }

  const run: RunState = { perSender: new Map(), filtered: 0, deferred: new Set() };
  /** The lowest UID held back in this run, per folder and read. */
  const firstDeferred = (result: FolderResult, outcomes: Map<number, MailOutcome>) => {
    const uids = result.mails.filter((mail) => outcomes.get(mail.uid) === 'deferred');
    return uids.length > 0 ? Math.min(...uids.map((mail) => mail.uid)) : null;
  };
  const handle = async (result: FolderResult): Promise<Map<number, MailOutcome>> => {
    const outcomes = new Map<number, MailOutcome>();
    for (const mail of result.mails) {
      const outcome = await steps.step((ctx) => storeMail(ctx, plan, result, mail, run));
      outcomes.set(mail.uid, outcome);
      if (outcome === 'filtered') run.filtered += 1;
      if (outcome === 'deferred') run.deferred.add(`${result.folder}\n${String(mail.uid)}`);
    }
    return outcomes;
  };

  let more = false;
  const mainResults = results.slice(0, plan.folders.length);
  const retryResults = results.slice(plan.folders.length);
  const retryOf = new Map(retryResults.map((result) => [result.folder, result]));
  for (const [index, result] of mainResults.entries()) {
    const plannedRetry = plan.folders[index]?.retryFromUid ?? null;
    const outcomes = await handle(result);
    // The second read of a folder, from the lowest UID still waiting (see the head comment).
    let retryFromUid: number | null = null;
    const retry = retryOf.get(result.folder);
    if (!result.started && plannedRetry !== null) {
      retryFromUid = plannedRetry;
      if (retry && !retry.started && retry.uidValidity === result.uidValidity) {
        const retryOutcomes = await handle(retry);
        const stillWaiting = firstDeferred(retry, retryOutcomes);
        // Everything up to the end of this read is done, unless something waits again; beyond
        // the main cursor nothing can wait.
        retryFromUid =
          stillWaiting ??
          (retry.more && retry.lastUid + 1 <= result.lastUid ? retry.lastUid + 1 : null);
      }
    }
    const waitingNow = firstDeferred(result, outcomes);
    if (waitingNow !== null) {
      retryFromUid = retryFromUid === null ? waitingNow : Math.min(retryFromUid, waitingNow);
    }
    await steps.step((ctx) =>
      repo.saveCursor(ctx, plan.mailboxId, {
        folder: result.folder,
        serverKey: plan.serverKey,
        uidValidity: result.uidValidity,
        lastUid: result.lastUid,
        retryFromUid,
      }),
    );
    // Only the regular read makes the next run follow at once; held-back mails wait for the
    // interval (a flood drains slowly).
    more ||= result.more;
  }
  await steps.step((ctx) => recordSuccess(ctx, plan.mailboxId, more, run));
  await steps.step((ctx) => retryOpenWork(ctx));
}

export function createFetchJob(deps: InboxDeps): WorkspaceStepsJob<FetchJobData> {
  return {
    ...fetchJobRef,
    handle: (steps, data) => runFetch(steps, deps, data),
  };
}
