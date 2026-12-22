// Reading the mailbox against the in-memory IMAP stand-in: only new mails, read
// once, folders opened read-only, attachments chosen from the structure before downloading,
// limits for depth, count, size and bytes per run, and the connection checks of sending.
import { describe, expect, it } from 'vitest';
import { MailTransportError } from '../failure.ts';
import type { MailServer } from '../transport.ts';
import { TEST_MAIL_POLICY } from '../testing.ts';
import { COLLECT_LIMITS, createMailInbox, planAttachments, type MimeNode } from './index.ts';
import { createMemoryImap, exeBytes, mailWith, pdfBytes } from './testing.ts';
import { cleanFileName, cleanMessageId, cleanSubject } from './structure.ts';

const server: MailServer = {
  host: '127.0.0.1',
  port: 993,
  security: 'tls',
  username: 'hallo@billjack.example',
  password: 'geheim-imap-passwort',
};

const xml = new TextEncoder().encode('<Invoice/>');

function setup(limits = COLLECT_LIMITS) {
  const imap = createMemoryImap();
  imap.folder('INBOX', 7);
  const inbox = createMailInbox({ policy: TEST_MAIL_POLICY, reader: imap, limits });
  return { imap, inbox };
}

describe('reading folders', () => {
  it('starts with what arrives from now on, then reads every new mail once', async () => {
    const { imap, inbox } = setup();
    imap.deliver('INBOX', mailWith({ attachments: [] })); // old mail – never swept up
    const [first] = await inbox.read(server, [{ folder: 'INBOX', cursor: null }]);
    expect(first).toMatchObject({ uidValidity: 7, lastUid: 1, mails: [], started: true });

    const uid = imap.deliver(
      'INBOX',
      mailWith({
        messageId: '<r-1@lieferant.billjack.example>',
        from: 'Rechnung@Lieferant.billjack.example',
        subject: 'Ihre Rechnung\r\nBcc: fremd@billjack.example',
        attachments: [{ name: 'rechnung.pdf', type: 'application/pdf', bytes: pdfBytes() }],
      }),
    );
    const [second] = await inbox.read(server, [
      { folder: 'INBOX', cursor: { uidValidity: 7, lastUid: first?.lastUid ?? 0 } },
    ]);
    expect(second).toMatchObject({ lastUid: uid, started: false, more: false });
    expect(second?.mails).toEqual([
      {
        uid,
        messageId: 'r-1@lieferant.billjack.example',
        fromAddress: 'rechnung@lieferant.billjack.example',
        subject: 'Ihre Rechnung Bcc: fremd@billjack.example',
        sentAt: new Date('2027-02-05T09:30:00Z'),
        attachments: [
          {
            position: 1,
            name: 'rechnung.pdf',
            declaredType: 'application/pdf',
            size: expect.any(Number) as number,
            bytes: pdfBytes(),
            skip: null,
          },
        ],
      },
    ]);

    const [third] = await inbox.read(server, [
      { folder: 'INBOX', cursor: { uidValidity: 7, lastUid: uid } },
    ]);
    expect(third?.mails).toEqual([]);
    expect(imap.opened).toEqual(['INBOX', 'INBOX', 'INBOX']);
  });

  it('starts anew when the folder got a new UIDVALIDITY', async () => {
    const { imap, inbox } = setup();
    imap.deliver('INBOX', mailWith({ attachments: [] }));
    imap.folder('INBOX', 8);
    const [result] = await inbox.read(server, [
      { folder: 'INBOX', cursor: { uidValidity: 7, lastUid: 0 } },
    ]);
    expect(result).toMatchObject({ uidValidity: 8, lastUid: 1, mails: [], started: true });
  });

  it('takes at most the mails of one run per folder and says more are waiting', async () => {
    const { imap, inbox } = setup({ ...COLLECT_LIMITS, mailsPerFolder: 2 });
    for (let index = 0; index < 3; index += 1) imap.deliver('INBOX', mailWith({ attachments: [] }));
    const [result] = await inbox.read(server, [
      { folder: 'INBOX', cursor: { uidValidity: 7, lastUid: 0 } },
    ]);
    expect(result?.mails.map((mail) => mail.uid)).toEqual([1, 2]);
    expect(result).toMatchObject({ lastUid: 2, more: true });
  });

  it('leaves a mail whole for the next run when the bytes of the run are used up', async () => {
    const big = new Uint8Array(3000).fill(0x41);
    const { imap, inbox } = setup({ ...COLLECT_LIMITS, bytesPerRun: 5000 });
    for (let index = 0; index < 3; index += 1) {
      imap.deliver(
        'INBOX',
        mailWith({
          attachments: [{ name: 'a.pdf', type: 'application/pdf', bytes: big, size: 3000 }],
        }),
      );
    }
    const [result] = await inbox.read(server, [
      { folder: 'INBOX', cursor: { uidValidity: 7, lastUid: 0 } },
    ]);
    // The first mail fits; the second would exceed the budget and waits whole.
    expect(result?.mails.map((mail) => mail.uid)).toEqual([1]);
    expect(result).toMatchObject({ lastUid: 1, more: true });
  });

  it('signs in at the checked address only and fails as a mail failure', async () => {
    const { imap, inbox } = setup();
    await inbox.read(server, [{ folder: 'INBOX', cursor: null }]);
    expect(imap.sessions).toEqual([
      {
        target: { address: '127.0.0.1', port: 993, security: 'tls', servername: undefined },
        username: 'hallo@billjack.example',
      },
    ]);
    await expect(inbox.read(server, [{ folder: 'Fehlt', cursor: null }])).rejects.toMatchObject({
      kind: 'folder_failed',
    });
    imap.fail = new MailTransportError('auth_failed', null, true);
    await expect(inbox.read(server, [{ folder: 'INBOX', cursor: null }])).rejects.toBeInstanceOf(
      MailTransportError,
    );
  });

  it('refuses an internal server without the switch for development', async () => {
    const imap = createMemoryImap();
    imap.folder('INBOX');
    const strict = createMailInbox({
      policy: { allowPrivateHosts: false, allowedPorts: [993] },
      reader: imap,
    });
    await expect(strict.read(server, [{ folder: 'INBOX', cursor: null }])).rejects.toMatchObject({
      kind: 'host_not_allowed',
    });
    expect(imap.sessions).toEqual([]);
  });
});

describe('choosing attachments', () => {
  const leaf = (overrides: Partial<MimeNode>): MimeNode => ({
    part: '2',
    type: 'application/pdf',
    encoding: 'base64',
    size: 400,
    disposition: 'attachment',
    dispositionParameters: { filename: 'rechnung.pdf' },
    ...overrides,
  });

  it('takes PDFs, pictures and XML; skips archives and other types without downloading', () => {
    const plans = planAttachments({
      type: 'multipart/mixed',
      childNodes: [
        { part: '1', type: 'text/plain', size: 20 },
        { part: '1.2', type: 'text/html', size: 20 },
        leaf({ part: '2' }),
        leaf({ part: '3', type: 'image/jpeg', dispositionParameters: { filename: 'beleg.jpg' } }),
        leaf({ part: '4', type: 'text/xml', dispositionParameters: { filename: 'x.xml' } }),
        leaf({ part: '5', type: 'application/zip', dispositionParameters: { filename: 'a.zip' } }),
        leaf({
          part: '6',
          type: 'application/octet-stream',
          dispositionParameters: { filename: 'b.7z' },
        }),
        leaf({
          part: '7',
          type: 'application/x-msdownload',
          dispositionParameters: { filename: 'c.exe' },
        }),
        leaf({
          part: '8',
          type: 'application/octet-stream',
          dispositionParameters: { filename: 'scan.pdf' },
        }),
        // An inline logo referenced from the HTML text is part of the text, not an attachment.
        leaf({ part: '9', type: 'image/png', disposition: 'inline', id: '<logo@x>' }),
      ],
    });
    expect(plans.map((plan) => [plan.position, plan.part, plan.name, plan.skip])).toEqual([
      [1, '2', 'rechnung.pdf', null],
      [2, '3', 'beleg.jpg', null],
      [3, '4', 'x.xml', null],
      [4, null, 'a.zip', 'archive'],
      [5, null, 'b.7z', 'archive'],
      [6, null, 'c.exe', 'type_not_supported'],
      [7, '8', 'scan.pdf', null],
    ]);
  });

  it('reads attached mails within the depth limit and lists what lies deeper as skipped', () => {
    let node: MimeNode = leaf({ part: '9.9' });
    for (let depth = 0; depth < 12; depth += 1) {
      node = {
        type: 'message/rfc822',
        childNodes: [{ type: 'multipart/mixed', childNodes: [node] }],
      };
    }
    const forwarded: MimeNode = {
      type: 'message/rfc822',
      childNodes: [{ type: 'multipart/mixed', childNodes: [leaf({ part: '2.2' })] }],
    };
    const plans = planAttachments({ type: 'multipart/mixed', childNodes: [forwarded, node] });
    expect(plans.map((plan) => [plan.part, plan.skip])).toEqual([
      ['2.2', null],
      [null, 'too_deep'],
    ]);
  });

  it('takes at most ten attachments and lists more as skipped – not endlessly', () => {
    const children = Array.from({ length: 50 }, (_, index) =>
      leaf({
        part: String(index + 2),
        dispositionParameters: { filename: `r${String(index)}.pdf` },
      }),
    );
    const plans = planAttachments({ type: 'multipart/mixed', childNodes: children });
    expect(plans).toHaveLength(20);
    expect(plans.filter((plan) => plan.skip === null)).toHaveLength(10);
    expect(plans.slice(10).every((plan) => plan.skip === 'too_many_attachments')).toBe(true);
  });

  it('skips what is larger than an upload, and empty parts', () => {
    const plans = planAttachments({
      type: 'multipart/mixed',
      childNodes: [leaf({ part: '2', size: 40 * 1024 * 1024 }), leaf({ part: '3', size: 0 })],
    });
    expect(plans.map((plan) => plan.skip)).toEqual(['too_large', 'empty']);
  });

  it('downloads only what was chosen, and marks too large downloads', async () => {
    const { imap, inbox } = setup({ ...COLLECT_LIMITS, bytesPerAttachment: 100 });
    imap.deliver(
      'INBOX',
      mailWith({
        attachments: [
          { name: 'rechnung.pdf', type: 'application/pdf', bytes: exeBytes(), size: 120 },
          { name: 'daten.zip', type: 'application/zip', bytes: pdfBytes() },
          { name: 'x.xml', type: 'application/xml', bytes: xml },
        ],
      }),
    );
    const [result] = await inbox.read(server, [
      { folder: 'INBOX', cursor: { uidValidity: 7, lastUid: 0 } },
    ]);
    expect(
      result?.mails[0]?.attachments.map((attachment) => [attachment.name, attachment.skip]),
    ).toEqual([
      ['rechnung.pdf', 'too_large'],
      ['daten.zip', 'archive'],
      ['x.xml', null],
    ]);
    expect(imap.downloads.map((download) => download.part)).toEqual(['2', '4']);
  });
});

describe('cleaning what a mail says about itself', () => {
  it('keeps names, subjects and Message-IDs as one line of text', () => {
    expect(cleanFileName('../../etc/passwd')).toBe('.._.._etc_passwd');
    expect(cleanFileName('Rechnung\r\n.pdf')).toBe('Rechnung .pdf');
    expect(cleanFileName('')).toBe('Anhang');
    expect(cleanFileName('a'.repeat(300))).toHaveLength(200);
    expect(cleanSubject('x'.repeat(300))).toHaveLength(200);
    expect(cleanSubject(' \t ')).toBeNull();
    expect(cleanMessageId('<a b@x>')).toBeNull();
    expect(cleanMessageId('<abc@billjack.example>')).toBe('abc@billjack.example');
  });
});
