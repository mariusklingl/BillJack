// Reading the new mails of a mailbox (MAIL-08): one IMAP session, every folder
// read-only, from the stored UID on. Of a mail only sender address, shortened subject and date are
// kept – never the text. The run is bounded: mails per folder, bytes per run; what does not fit
// is left for the next run (the cursor only moves past mails that were handled completely).
import {
  INBOX_MAX_BYTES_PER_RUN,
  INBOX_MAX_MAILS_PER_RUN,
  MAX_UPLOAD_BYTES,
  type InboxSkipReason,
} from '@billjack/contracts';
import type { ImapReadSession } from './reader.ts';
import {
  cleanAddress,
  cleanMessageId,
  cleanSubject,
  planAttachments,
  STRUCTURE_LIMITS,
  type AttachmentPlan,
} from './structure.ts';

export interface FolderCursor {
  readonly uidValidity: number;
  readonly lastUid: number;
}

export interface InboundAttachment {
  readonly position: number;
  readonly name: string;
  readonly declaredType: string;
  readonly size: number;
  /** The decoded bytes; `null` when skipped. */
  readonly bytes: Uint8Array | null;
  readonly skip: InboxSkipReason | null;
}

export interface InboundMail {
  readonly uid: number;
  readonly messageId: string | null;
  readonly fromAddress: string | null;
  readonly subject: string | null;
  readonly sentAt: Date | null;
  readonly attachments: readonly InboundAttachment[];
}

export interface FolderResult {
  readonly folder: string;
  readonly uidValidity: number;
  /** Every mail up to this UID was handled; the next run starts above it. */
  readonly lastUid: number;
  readonly mails: readonly InboundMail[];
  /** The folder was read for the first time or its UIDVALIDITY changed: reading starts now. */
  readonly started: boolean;
  /** More mails wait than this run took. */
  readonly more: boolean;
}

export interface CollectLimits {
  readonly mailsPerFolder: number;
  readonly bytesPerRun: number;
  readonly bytesPerAttachment: number;
}

export const COLLECT_LIMITS: CollectLimits = {
  mailsPerFolder: INBOX_MAX_MAILS_PER_RUN,
  bytesPerRun: INBOX_MAX_BYTES_PER_RUN,
  bytesPerAttachment: MAX_UPLOAD_BYTES,
};

/** What is left of the bytes a run may download – shared by all folders of the run. */
export interface ByteBudget {
  remaining: number;
}

/** Bytes an attachment will have at most once decoded: never more than as sent (encoded). */
const expectedBytes = (plan: AttachmentPlan): number => plan.size;

async function fetchAttachment(
  session: ImapReadSession,
  uid: number,
  plan: AttachmentPlan,
  budget: ByteBudget,
  limits: CollectLimits,
): Promise<InboundAttachment> {
  const base = {
    position: plan.position,
    name: plan.name,
    declaredType: plan.declaredType,
    size: plan.size,
  };
  if (plan.skip !== null || plan.part === null) {
    return { ...base, bytes: null, skip: plan.skip ?? 'empty' };
  }
  if (expectedBytes(plan) > budget.remaining) return { ...base, bytes: null, skip: 'run_limit' };
  const bytes = await session.download(uid, plan.part, limits.bytesPerAttachment);
  if (bytes === null || bytes.length === 0) return { ...base, bytes: null, skip: 'empty' };
  budget.remaining -= bytes.length;
  if (bytes.length > limits.bytesPerAttachment) return { ...base, bytes: null, skip: 'too_large' };
  return { ...base, bytes, skip: null };
}

/**
 * Reads one folder. The first read (or a changed UIDVALIDITY) only notes where the folder stands:
 * BillJack takes what arrives from now on and never sweeps up an old mailbox. A mail is taken
 * whole or not at all – when the byte budget is used up, the run ends before it.
 */
export async function readFolder(
  session: ImapReadSession,
  folder: string,
  cursor: FolderCursor | null,
  budget: ByteBudget,
  limits: CollectLimits = COLLECT_LIMITS,
): Promise<FolderResult> {
  const state = await session.open(folder);
  if (cursor === null || cursor.uidValidity !== state.uidValidity) {
    return {
      folder,
      uidValidity: state.uidValidity,
      lastUid: Math.max(0, state.uidNext - 1),
      mails: [],
      started: true,
      more: false,
    };
  }

  const listed = await session.listAfter(cursor.lastUid, limits.mailsPerFolder + 1);
  let more = listed.length > limits.mailsPerFolder;
  const mails: InboundMail[] = [];
  let lastUid = cursor.lastUid;
  for (const message of listed.slice(0, limits.mailsPerFolder)) {
    const plans = planAttachments(message.structure, {
      ...STRUCTURE_LIMITS,
      maxBytes: limits.bytesPerAttachment,
    });
    const expected = plans
      .filter((plan) => plan.skip === null)
      .reduce((sum, plan) => sum + expectedBytes(plan), 0);
    // Taken whole or left for the next run – unless nothing was downloaded yet in this run (a
    // single mail larger than the budget takes what fits; the rest is listed as skipped).
    const downloadedBefore = budget.remaining < limits.bytesPerRun;
    if (expected > budget.remaining && downloadedBefore) {
      more = true;
      break;
    }
    const attachments: InboundAttachment[] = [];
    for (const plan of plans) {
      attachments.push(await fetchAttachment(session, message.uid, plan, budget, limits));
    }
    mails.push({
      uid: message.uid,
      messageId: cleanMessageId(message.envelope.messageId),
      fromAddress: cleanAddress(message.envelope.fromAddress),
      subject: cleanSubject(message.envelope.subject),
      sentAt: message.envelope.date,
      attachments,
    });
    lastUid = message.uid;
  }
  return { folder, uidValidity: state.uidValidity, lastUid, mails, started: false, more };
}
