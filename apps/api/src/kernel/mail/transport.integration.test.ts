// The SMTP side of the mail transport against a real mail catcher (Mailpit in Docker): what goes
// over the wire, the target check before any connection, and the refusal of a server that does
// not offer encryption when encryption is required.
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { composeMessage } from './compose.ts';
import { MailTransportError } from './failure.ts';
import { STRICT_MAIL_POLICY } from './policy.ts';
import { createRecordingImap, startMailpit, TEST_MAIL_POLICY, type Mailpit } from './testing.ts';
import { createMailTransport, type MailServer } from './transport.ts';

let mailpit: Mailpit;
const imap = createRecordingImap();
const PASSWORD = 'Erfunden-Geheim-2027';
const pdf = new TextEncoder().encode('%PDF-1.7\n% erfundenes Dokument\n%%EOF\n');

const server = (): MailServer => ({
  host: mailpit.smtpHost,
  port: mailpit.smtpPort,
  security: 'none',
  username: 'hallo@billjack.example',
  password: PASSWORD,
});

const kindOf = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
    return 'ok';
  } catch (error) {
    return error instanceof MailTransportError ? error.kind : String(error);
  }
};

beforeAll(async () => {
  mailpit = await startMailpit();
}, 120_000);

afterAll(async () => {
  await mailpit?.stop();
});

beforeEach(async () => {
  await mailpit.clear();
});

describe('mail transport (SMTP against Mailpit)', () => {
  it('delivers exactly the composed message; Bcc only in the envelope', async () => {
    const transport = createMailTransport({ policy: TEST_MAIL_POLICY, imap });
    const composed = await composeMessage({
      from: { name: 'Nordlicht Webstudio', email: 'hallo@billjack.example' },
      to: ['buchhaltung@holzwerk.example'],
      cc: [],
      bcc: ['ablage@billjack.example'],
      subject: 'Rechnung RE-1001 von Nordlicht Webstudio',
      text: 'Guten Tag,\n\nanbei die Rechnung RE-1001.',
      attachments: [{ name: 'RE-1001.pdf', mime: 'application/pdf', bytes: pdf }],
      messageId: '<0190f00d@billjack.example>',
      date: new Date('2027-03-05T09:30:00Z'),
    });
    await transport.verifySmtp(server(), 'billjack.example');
    await transport.send(server(), 'billjack.example', {
      raw: composed.raw,
      from: composed.envelope.from,
      to: composed.envelope.to,
    });

    const [message] = await mailpit.messages();
    expect(message?.Subject).toBe('Rechnung RE-1001 von Nordlicht Webstudio');
    const raw = await mailpit.raw(message?.ID ?? '');
    // What was sent has no Bcc header (Mailpit adds one of its own to the stored copy).
    expect(Buffer.from(composed.raw).toString('utf8')).not.toContain('ablage@billjack.example');
    expect(raw).toMatch(/^Message-ID: <0190f00d@billjack.example>$/m);
    const [attachment] = await mailpit.attachments(message?.ID ?? '');
    const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
    expect(hash(attachment?.bytes ?? new Uint8Array())).toBe(hash(pdf));
    // The Bcc recipient was in the envelope: Mailpit lists it.
    expect(message?.Bcc?.map((entry) => entry.Address)).toEqual(['ablage@billjack.example']);
  });

  it('refuses a private mail server without the switch – before connecting', async () => {
    const transport = createMailTransport({ policy: STRICT_MAIL_POLICY, imap });
    expect(await kindOf(transport.verifySmtp(server(), 'billjack.example'))).toBe(
      'host_not_allowed',
    );
    expect(await mailpit.messages()).toEqual([]);
  });

  it('refuses a server without STARTTLS when encryption is required', async () => {
    const transport = createMailTransport({
      policy: TEST_MAIL_POLICY,
      imap,
      timeouts: { connect: 5_000, socket: 5_000 },
    });
    const failure = await transport
      .verifySmtp({ ...server(), security: 'starttls' }, 'billjack.example')
      .then(
        () => null,
        (error: unknown) => error,
      );
    expect(failure).toBeInstanceOf(MailTransportError);
    expect((failure as MailTransportError).kind).toBe('insecure_connection');
    expect(JSON.stringify(failure)).not.toContain(PASSWORD);
    expect((failure as MailTransportError).message).not.toContain(PASSWORD);
  });

  it('hands IMAP the checked address, never a second lookup', async () => {
    const transport = createMailTransport({
      policy: TEST_MAIL_POLICY,
      imap,
      lookup: () => Promise.resolve(['127.0.0.1']),
    });
    await transport.verifyImap(
      {
        host: 'imap.billjack.example',
        port: 993,
        security: 'tls',
        username: 'hallo',
        password: PASSWORD,
      },
      'Gesendet',
    );
    expect(imap.verified.at(-1)).toMatchObject({
      target: { address: '127.0.0.1', servername: 'imap.billjack.example', port: 993 },
      folder: 'Gesendet',
    });
  });
});
