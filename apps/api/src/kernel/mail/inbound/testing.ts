// An IMAP mailbox in memory for the tests of the inbox – no server needed. It
// offers exactly the read-only interface of `ImapReader`, records what was opened and downloaded,
// and can be made to fail. Mails are built with `mailWith` from invented data.
import { MailTransportError } from '../failure.ts';
import type { ImapCredentials } from '../imap.ts';
import type { ResolvedTarget } from '../target.ts';
import type { ImapListedMessage, ImapReader } from './reader.ts';
import type { MimeNode } from './structure.ts';

export interface MemoryMail {
  readonly messageId: string | null;
  readonly fromAddress: string | null;
  readonly subject: string | null;
  readonly date: Date | null;
  readonly structure: MimeNode;
  /** Decoded content per part number. */
  readonly parts: Readonly<Record<string, Uint8Array>>;
}

interface MemoryFolder {
  uidValidity: number;
  uidNext: number;
  mails: { uid: number; mail: MemoryMail }[];
}

export interface MemoryImap extends ImapReader {
  /** Creates a folder (or gives it a new UIDVALIDITY, as a server does when it is recreated). */
  folder(name: string, uidValidity?: number): void;
  /** Puts a mail into a folder; returns its UID. */
  deliver(folder: string, mail: MemoryMail): number;
  /** Every session: target and user name. */
  readonly sessions: { target: ResolvedTarget; username: string }[];
  /** Every folder opened (always read-only – the interface has no other way). */
  readonly opened: string[];
  /** Every part downloaded. */
  readonly downloads: { uid: number; part: string }[];
  /** While set, every session fails with it. */
  fail: MailTransportError | null;
}

export function createMemoryImap(): MemoryImap {
  const folders = new Map<string, MemoryFolder>();
  const imap: MemoryImap = {
    sessions: [],
    opened: [],
    downloads: [],
    fail: null,
    folder: (name, uidValidity = 1) => {
      const existing = folders.get(name);
      if (existing) {
        existing.uidValidity = uidValidity;
        return;
      }
      folders.set(name, { uidValidity, uidNext: 1, mails: [] });
    },
    deliver: (name, mail) => {
      const folder = folders.get(name);
      if (!folder) throw new Error(`No folder ${name}`);
      const uid = folder.uidNext;
      folder.uidNext += 1;
      folder.mails.push({ uid, mail });
      return uid;
    },
    session: (target, credentials: ImapCredentials, _timeouts, work) => {
      if (imap.fail) return Promise.reject(imap.fail);
      imap.sessions.push({ target, username: credentials.username });
      let current: MemoryFolder | null = null;
      return work({
        open: (name) => {
          const folder = folders.get(name);
          if (!folder) {
            return Promise.reject(new MailTransportError('folder_failed', null, true));
          }
          imap.opened.push(name);
          current = folder;
          return Promise.resolve({ uidValidity: folder.uidValidity, uidNext: folder.uidNext });
        },
        listAfter: (afterUid, limit) => {
          if (!current) return Promise.reject(new Error('No folder open'));
          const listed: ImapListedMessage[] = current.mails
            .filter((entry) => entry.uid > afterUid)
            .slice(0, limit)
            .map(({ uid, mail }) => ({
              uid,
              envelope: {
                messageId: mail.messageId,
                fromAddress: mail.fromAddress,
                subject: mail.subject,
                date: mail.date,
              },
              structure: mail.structure,
            }));
          return Promise.resolve(listed);
        },
        download: (uid, part, maxBytes) => {
          const entry = current?.mails.find((candidate) => candidate.uid === uid);
          imap.downloads.push({ uid, part });
          const bytes = entry?.mail.parts[part];
          if (bytes === undefined) return Promise.resolve(null);
          return Promise.resolve(bytes.slice(0, maxBytes + 1));
        },
      });
    },
  };
  return imap;
}

export interface MemoryAttachment {
  readonly name: string;
  readonly type: string;
  readonly bytes: Uint8Array;
  /** Default `attachment`. */
  readonly disposition?: 'attachment' | 'inline';
  /** A Content-ID: referenced from the HTML text. */
  readonly contentId?: string;
  /** Size the server reports; default: base64 size of the bytes. */
  readonly size?: number;
}

/** A mail with a text part and the given attachments (multipart/mixed). */
export function mailWith(input: {
  readonly messageId?: string | null;
  readonly from?: string | null;
  readonly subject?: string | null;
  readonly date?: Date | null;
  readonly attachments: readonly MemoryAttachment[];
  /** Extra nodes appended to the top level as they are (e.g. an attached mail). */
  readonly extraNodes?: readonly MimeNode[];
}): MemoryMail {
  const parts: Record<string, Uint8Array> = { '1': new TextEncoder().encode('Hallo, anbei.') };
  const children: MimeNode[] = [
    { part: '1', type: 'text/plain', parameters: { charset: 'utf-8' }, size: 13 },
  ];
  input.attachments.forEach((attachment, index) => {
    const part = String(index + 2);
    parts[part] = attachment.bytes;
    children.push({
      part,
      type: attachment.type,
      parameters: { name: attachment.name },
      encoding: 'base64',
      size: attachment.size ?? Math.ceil(attachment.bytes.length / 3) * 4,
      disposition: attachment.disposition ?? 'attachment',
      dispositionParameters: { filename: attachment.name },
      ...(attachment.contentId === undefined ? {} : { id: attachment.contentId }),
    });
  });
  return {
    messageId: input.messageId === undefined ? null : input.messageId,
    fromAddress: input.from === undefined ? 'rechnung@lieferant.billjack.example' : input.from,
    subject: input.subject === undefined ? 'Ihre Rechnung' : input.subject,
    date: input.date === undefined ? new Date('2027-02-05T09:30:00Z') : input.date,
    structure: { type: 'multipart/mixed', childNodes: [...children, ...(input.extraNodes ?? [])] },
    parts,
  };
}

/** Bytes of a minimal PDF (invented, enough for the kernel's content check). */
export function pdfBytes(text = 'Rechnung'): Uint8Array {
  return new TextEncoder().encode(
    `%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n% ${text}\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`,
  );
}

/** Bytes of a Windows program (MZ header) – what an `.exe` posing as `.pdf` would carry. */
export function exeBytes(): Uint8Array {
  const bytes = new Uint8Array(512);
  bytes.set([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00]);
  bytes.set(new TextEncoder().encode('This program cannot be run in DOS mode.'), 78);
  bytes.set([0x50, 0x45, 0x00, 0x00], 128);
  return bytes;
}
