// The mail catcher of the end-to-end stack (Mailpit): finds the mails of a test by their own
// invented recipient address, so the shared catcher of the development environment does not
// confuse them with anything else.
import { expect } from '@playwright/test';

const BASE = process.env['E2E_MAILPIT_URL'] ?? 'http://127.0.0.1:8025';

export type MailSummary = {
  ID: string;
  Subject: string;
  To: { Address: string }[];
  Attachments: number;
  Snippet: string;
};

export type MailDetail = MailSummary & {
  Text: string;
  HTML: string;
  Attachments: { PartID: string; FileName: string; ContentType: string; Size: number }[];
};

/** Waits until a mail to `to` (optionally with a subject fragment) has arrived and returns it. */
export async function waitForMail(to: string, subject?: string): Promise<MailDetail> {
  let found: MailSummary | undefined;
  await expect
    .poll(
      async () => {
        const query = encodeURIComponent(`to:${to}${subject ? ` subject:"${subject}"` : ''}`);
        const reply = await fetch(`${BASE}/api/v1/search?query=${query}`);
        const list = (await reply.json()) as { messages: MailSummary[] };
        found = list.messages[0];
        return found?.ID ?? '';
      },
      { message: `a mail to ${to} arrives in the mail catcher`, timeout: 30_000 },
    )
    .not.toBe('');
  const reply = await fetch(`${BASE}/api/v1/message/${found?.ID ?? ''}`);
  return (await reply.json()) as MailDetail;
}

/** The bytes of one attachment of a mail. */
export async function attachmentOf(mail: MailDetail, partId: string): Promise<Buffer> {
  const reply = await fetch(`${BASE}/api/v1/message/${mail.ID}/part/${partId}`);
  return Buffer.from(await reply.arrayBuffer());
}

/** Mails to the address, newest first (for "no mail has arrived" checks). */
export async function mailsTo(to: string): Promise<MailSummary[]> {
  const reply = await fetch(`${BASE}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`);
  return ((await reply.json()) as { messages: MailSummary[] }).messages;
}
