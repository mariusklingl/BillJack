import { describe, expect, it } from 'vitest';
import { composeMessage, oneLine } from './compose.ts';
import { cleanDetail, imapFailure, smtpFailure } from './failure.ts';

const USER = 'hallo@billjack.example';
const PASSWORD = 'Erfunden-Geheim-2027';
const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64');

describe('cleaned server answers', () => {
  it('never contain user name or password – also not Base64-encoded', () => {
    const answer = [
      `535 5.7.8 Error: authentication failed for ${USER} with ${PASSWORD}`,
      `AUTH PLAIN ${b64(`\0${USER}\0${PASSWORD}`)}`,
      `334 ${b64(PASSWORD)}`,
    ].join('\r\n');
    const clean = cleanDetail(answer, [USER, PASSWORD]) ?? '';
    expect(clean).not.toContain(PASSWORD);
    expect(clean).not.toContain(USER);
    expect(clean).not.toContain(b64(PASSWORD));
    expect(clean).not.toMatch(/[\r\n]/);
    expect(clean).toContain('535 5.7.8 Error: authentication failed');
  });

  it('are one line of at most 300 characters', () => {
    const clean = cleanDetail(`550 ${'x'.repeat(500)}\n\u0007`, []) ?? '';
    expect(clean.length).toBe(300);
    expect(cleanDetail('  \r\n ', [])).toBeNull();
    expect(cleanDetail(undefined, [])).toBeNull();
  });
});

describe('failure kinds', () => {
  const secrets = [USER, PASSWORD];
  it('maps SMTP errors and says whether another attempt can help', () => {
    const auth = smtpFailure(
      Object.assign(new Error('Invalid login'), {
        code: 'EAUTH',
        responseCode: 535,
        response: `535 no ${PASSWORD}`,
      }),
      secrets,
    );
    expect(auth).toMatchObject({ kind: 'auth_failed', permanent: true });
    expect(auth.detail).not.toContain(PASSWORD);
    expect(auth.message).not.toContain(PASSWORD);
    expect(
      smtpFailure(
        Object.assign(new Error('Recipient'), { code: 'EENVELOPE', responseCode: 550 }),
        secrets,
      ),
    ).toMatchObject({ kind: 'recipient_rejected', permanent: true });
    expect(
      smtpFailure(
        Object.assign(new Error('Greylisted'), { code: 'EENVELOPE', responseCode: 451 }),
        secrets,
      ),
    ).toMatchObject({ kind: 'recipient_rejected', permanent: false });
    expect(
      smtpFailure(Object.assign(new Error('Connection timeout'), { code: 'ETIMEDOUT' }), secrets),
    ).toMatchObject({ kind: 'timeout', permanent: false });
    expect(
      smtpFailure(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ESOCKET' }), secrets),
    ).toMatchObject({ kind: 'connection_failed', permanent: false });
    expect(smtpFailure(new Error('Server does not support STARTTLS'), secrets)).toMatchObject({
      kind: 'insecure_connection',
      permanent: true,
    });
  });

  it('maps IMAP errors', () => {
    expect(
      imapFailure(
        Object.assign(new Error('Command failed'), { authenticationFailed: true }),
        secrets,
      ),
    ).toMatchObject({ kind: 'auth_failed', permanent: true });
    expect(
      imapFailure(
        Object.assign(new Error('Command failed'), { serverResponseCode: 'NONEXISTENT' }),
        secrets,
      ),
    ).toMatchObject({ kind: 'folder_failed', permanent: true });
    expect(imapFailure(Object.assign(new Error('x'), { tlsFailed: true }), secrets)).toMatchObject({
      kind: 'insecure_connection',
    });
  });
});

describe('composed message', () => {
  const base = {
    from: { name: 'Nordlicht Webstudio', email: 'hallo@billjack.example' },
    to: ['buchhaltung@holzwerk.example'],
    cc: ['kopie@holzwerk.example'],
    bcc: ['ablage@billjack.example'],
    subject: 'Rechnung RE-1001',
    text: 'Guten Tag,\nanbei die Rechnung.',
    attachments: [
      { name: 'RE-1001.pdf', mime: 'application/pdf', bytes: new Uint8Array([37, 80, 68, 70]) },
    ],
    messageId: '<0190abcd@billjack.example>',
    date: new Date('2027-03-05T09:30:00Z'),
  };

  it('neutralizes line breaks in subject and sender name (header injection)', async () => {
    const composed = await composeMessage({
      ...base,
      subject: 'Rechnung\r\nBcc: fremd@angreifer.example',
      from: { name: 'Jana\nX-Evil: 1', email: 'hallo@billjack.example' },
    });
    const raw = Buffer.from(composed.raw).toString('utf8');
    const headers = raw.slice(0, raw.indexOf('\r\n\r\n'));
    expect(headers).not.toMatch(/^Bcc:/m);
    expect(headers).not.toMatch(/^X-Evil:/m);
    expect(headers).toMatch(/^Subject: Rechnung Bcc: fremd@angreifer.example$/m);
    expect(oneLine('a\u2028b\u0000c')).toBe('a b c');
  });

  it('keeps Bcc out of the headers but in the envelope, and is plain text with the attachment', async () => {
    const composed = await composeMessage(base);
    const raw = Buffer.from(composed.raw).toString('utf8');
    expect(raw).not.toContain('ablage@billjack.example');
    expect(composed.envelope.to).toEqual([
      'buchhaltung@holzwerk.example',
      'kopie@holzwerk.example',
      'ablage@billjack.example',
    ]);
    expect(raw).toMatch(/^Message-ID: <0190abcd@billjack.example>$/m);
    expect(raw).toContain('Content-Type: text/plain');
    expect(raw).not.toContain('text/html');
    expect(raw).toContain('filename=RE-1001.pdf');
  });

  it('refuses an address that is not one', async () => {
    await expect(
      composeMessage({ ...base, to: ['buchhaltung@holzwerk.example\r\nBcc: x@y.example'] }),
    ).rejects.toThrow('Invalid mail address');
  });
});
