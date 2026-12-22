// Builds the RFC 5322 message once: the same bytes go to the SMTP server and into the sent
// folder. Plain text only (no HTML, no remote content, no tracking). Everything that ends up in
// a header is one line without control characters (header injection, docs/security.md §6);
// addresses are checked one by one.
import MailComposer from 'nodemailer/lib/mail-composer';
import { z } from 'zod';

export interface OutgoingAttachment {
  readonly name: string;
  readonly mime: string;
  readonly bytes: Uint8Array;
}

export interface OutgoingMessage {
  readonly from: { readonly name: string; readonly email: string };
  readonly to: readonly string[];
  readonly cc: readonly string[];
  /** Only in the envelope, never in a header of the message. */
  readonly bcc: readonly string[];
  readonly subject: string;
  readonly text: string;
  readonly attachments: readonly OutgoingAttachment[];
  /** `<id@domain>` – fixed per message, so every attempt sends the same message. */
  readonly messageId: string;
  readonly date: Date;
}

export interface ComposedMessage {
  readonly raw: Uint8Array;
  /** Envelope sender and every recipient (To, Cc, Bcc). */
  readonly envelope: { readonly from: string; readonly to: readonly string[] };
}

const addressSchema = z.email().max(254);
const messageIdSchema = z.string().regex(/^<[A-Za-z0-9.\-_]+@[A-Za-z0-9.-]+>$/);

/** One line: control characters and line breaks become spaces. */
export function oneLine(value: string): string {
  return value
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function address(value: string): string {
  const parsed = addressSchema.safeParse(value);
  if (!parsed.success) throw new Error('Invalid mail address');
  return parsed.data;
}

/** The domain of an address – used for `Message-ID` and the SMTP greeting (`EHLO`). */
export function domainOf(email: string): string {
  return address(email).split('@')[1] ?? 'localhost';
}

export async function composeMessage(message: OutgoingMessage): Promise<ComposedMessage> {
  const from = address(message.from.email);
  const to = message.to.map(address);
  const cc = message.cc.map(address);
  const bcc = message.bcc.map(address);
  const composer = new MailComposer({
    from: { name: oneLine(message.from.name), address: from },
    to: [...to],
    ...(cc.length > 0 ? { cc: [...cc] } : {}),
    subject: oneLine(message.subject),
    text: message.text.replace(/\r\n?/g, '\n'),
    messageId: messageIdSchema.parse(message.messageId),
    date: message.date,
    attachments: message.attachments.map((attachment) => ({
      filename: oneLine(attachment.name),
      content: Buffer.from(attachment.bytes),
      contentType: attachment.mime,
    })),
    textEncoding: 'quoted-printable',
    disableFileAccess: true,
    disableUrlAccess: true,
    newline: 'windows',
  });
  const raw = await composer.compile().build();
  return { raw: new Uint8Array(raw), envelope: { from, to: [...to, ...cc, ...bcc] } };
}
