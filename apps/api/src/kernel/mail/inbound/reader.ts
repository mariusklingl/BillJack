// The read side of IMAP behind a narrow interface: open a folder read-only
// (EXAMINE), list what came after a UID, download one part. Nothing else is possible through it –
// no flags, no moving, no deleting, no append. The real driver is imapflow; tests use the
// in-memory stand-in of `testing.ts`.
import type { ImapFlow, MessageStructureObject } from 'imapflow';
import { imapFailure } from '../failure.ts';
import { connectImap, type ImapCredentials, type ImapTimeouts } from '../imap.ts';
import type { ResolvedTarget } from '../target.ts';
import type { MimeNode } from './structure.ts';

export interface ImapEnvelope {
  readonly messageId: string | null;
  readonly fromAddress: string | null;
  readonly subject: string | null;
  readonly date: Date | null;
}

export interface ImapListedMessage {
  readonly uid: number;
  readonly envelope: ImapEnvelope;
  readonly structure: MimeNode | null;
}

export interface ImapFolderState {
  /** UIDVALIDITY of the folder: when it changes, all UIDs mean something else. */
  readonly uidValidity: number;
  /** The UID the next mail will get; every existing mail has a smaller one. */
  readonly uidNext: number;
}

export interface ImapReadSession {
  /** Opens the folder read-only (EXAMINE) – nothing in it can change through this session. */
  open(folder: string): Promise<ImapFolderState>;
  /** Mails of the open folder with a UID above `afterUid`, ascending, at most `limit`. */
  listAfter(afterUid: number, limit: number): Promise<ImapListedMessage[]>;
  /**
   * The decoded content of a part (transfer encoding removed), without setting `\Seen`. Stops
   * reading after `maxBytes + 1` bytes, so a longer result means "too large"; `null` when the
   * server has no such part.
   */
  download(uid: number, part: string, maxBytes: number): Promise<Uint8Array | null>;
}

export interface ImapReader {
  /** Signs in, runs `work`, signs out. Throws `MailTransportError`. */
  session<T>(
    target: ResolvedTarget,
    credentials: ImapCredentials,
    timeouts: ImapTimeouts,
    work: (session: ImapReadSession) => Promise<T>,
  ): Promise<T>;
}

const toNode = (structure: MessageStructureObject | undefined): MimeNode | null =>
  structure ?? null;

function envelopeOf(message: Awaited<ReturnType<ImapFlow['fetchAll']>>[number]): ImapEnvelope {
  const envelope = message.envelope;
  const date = envelope?.date instanceof Date ? envelope.date : null;
  return {
    messageId: envelope?.messageId ?? null,
    fromAddress: envelope?.from?.[0]?.address ?? null,
    subject: envelope?.subject ?? null,
    date: date !== null && !Number.isNaN(date.getTime()) ? date : null,
  };
}

async function readLimited(content: NodeJS.ReadableStream, maxBytes: number): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  for await (const chunk of content) {
    const bytes = typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk;
    chunks.push(bytes);
    length += bytes.length;
    if (length > maxBytes) break;
  }
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

function sessionOf(client: ImapFlow): ImapReadSession {
  return {
    open: async (folder) => {
      // `readOnly` → EXAMINE: the server keeps every flag as it is.
      const mailbox = await client.mailboxOpen(folder, { readOnly: true });
      let uidNext = mailbox.uidNext;
      if (!Number.isSafeInteger(uidNext) || uidNext < 1) {
        const all = await client.search({ all: true }, { uid: true });
        uidNext = (Array.isArray(all) && all.length > 0 ? Math.max(...all) : 0) + 1;
      }
      return { uidValidity: Number(mailbox.uidValidity), uidNext };
    },
    listAfter: async (afterUid, limit) => {
      const found = await client.search({ uid: `${String(afterUid + 1)}:*` }, { uid: true });
      // `n:*` also names the last mail when there is none above n.
      const uids = (Array.isArray(found) ? found : [])
        .filter((uid) => uid > afterUid)
        .toSorted((a, b) => a - b)
        .slice(0, limit);
      if (uids.length === 0) return [];
      const messages = await client.fetchAll(
        uids.join(','),
        { uid: true, envelope: true, bodyStructure: true },
        { uid: true },
      );
      return messages
        .filter((message) => message.uid > afterUid)
        .toSorted((a, b) => a.uid - b.uid)
        .map((message) => ({
          uid: message.uid,
          envelope: envelopeOf(message),
          structure: toNode(message.bodyStructure),
        }));
    },
    download: async (uid, part, maxBytes) => {
      const result = await client.download(String(uid), part, {
        uid: true,
        maxBytes: maxBytes + 1,
      });
      if (!result.content) return null;
      try {
        return await readLimited(result.content, maxBytes);
      } finally {
        result.content.destroy();
      }
    },
  };
}

export const imapflowReader: ImapReader = {
  session: async (target, credentials, timeouts, work) => {
    const client = connectImap(target, credentials, timeouts);
    // Without a listener an 'error' event would crash the process.
    client.on('error', () => undefined);
    const secrets = [credentials.username, credentials.password];
    try {
      await client.connect();
      const result = await work(sessionOf(client));
      await client.logout();
      return result;
    } catch (error) {
      client.close();
      throw imapFailure(error, secrets);
    }
  },
};
