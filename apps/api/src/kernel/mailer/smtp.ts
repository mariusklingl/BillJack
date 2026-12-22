// SMTP driver of the system mailer (nodemailer). TLS is mandatory: implicit TLS on port 465,
// STARTTLS everywhere else, certificates are verified (docs/security.md §6). The only
// exception is a mail catcher (Mailpit) on the loopback interface in development.
import { createTransport } from 'nodemailer';
import { systemMailSchema, type Mailer } from './mailer.ts';

export interface SmtpSettings {
  readonly host: string;
  readonly port: number;
  readonly user: string | undefined;
  readonly password: string | undefined;
  /** Sender address, e.g. `BillJack <no-reply@billjack.example>`. */
  readonly from: string;
  /** Plain connection without TLS – only for a local mail catcher in development. */
  readonly allowInsecure: boolean;
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

/** True for hosts where an unencrypted connection never leaves the machine. */
export function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.toLowerCase());
}

export function createSmtpMailer(settings: SmtpSettings): Mailer {
  if (settings.allowInsecure && !isLoopbackHost(settings.host)) {
    throw new Error(
      'SMTP without TLS is only allowed for a mail catcher on the loopback interface',
    );
  }
  const implicitTls = settings.port === 465;
  const transport = createTransport({
    host: settings.host,
    port: settings.port,
    secure: !settings.allowInsecure && implicitTls,
    requireTLS: !settings.allowInsecure && !implicitTls,
    ignoreTLS: settings.allowInsecure,
    tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
    ...(settings.user === undefined
      ? {}
      : { auth: { user: settings.user, pass: settings.password ?? '' } }),
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
    // Never let nodemailer write protocol traffic (which contains the mail) to a log.
    logger: false,
    debug: false,
  });

  return {
    send: async (mail) => {
      const parsed = systemMailSchema.parse(mail);
      await transport.sendMail({
        from: settings.from,
        to: parsed.to,
        subject: parsed.subject,
        text: parsed.text,
        // An HTML part only from a fixed template without remote content or tracking.
        ...(parsed.html === undefined ? {} : { html: parsed.html }),
        textEncoding: 'quoted-printable',
      });
    },
  };
}
