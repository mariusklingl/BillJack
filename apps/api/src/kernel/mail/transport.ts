// Mail transport of the workspaces' own mailboxes – not the system mail of the
// instance (`kernel/mailer`). Every connection first goes through `resolveTarget` (no internal
// addresses, allowed ports, encryption), then to exactly the checked address, with time limits,
// verified certificates and no protocol logging. Failures come out as `MailTransportError`.
import type { MailSecurity } from '@billjack/contracts';
import { createTransport } from 'nodemailer';
import { MailTransportError, smtpFailure } from './failure.ts';
import { imapflowClient, type ImapClient } from './imap.ts';
import type { MailPolicy } from './policy.ts';
import { resolveTarget, systemLookup, type Lookup, type ResolvedTarget } from './target.ts';

export interface MailServer {
  readonly host: string;
  readonly port: number;
  readonly security: MailSecurity;
  readonly username: string;
  readonly password: string;
}

export interface MailTransport {
  /** Resolves and checks a server without connecting (saving the mailbox). */
  checkServer(server: Pick<MailServer, 'host' | 'port' | 'security'>): Promise<void>;
  /** Connects and signs in, sends nothing. */
  verifySmtp(server: MailServer, heloName: string): Promise<void>;
  /** Connects, signs in and checks that the folder exists. */
  verifyImap(server: MailServer, folder: string): Promise<void>;
  /** Hands the message to the server; resolves once the server accepted every recipient. */
  send(
    server: MailServer,
    heloName: string,
    message: { readonly raw: Uint8Array; readonly from: string; readonly to: readonly string[] },
  ): Promise<void>;
  /** Appends the sent message to a folder, marked as read. */
  appendSent(server: MailServer, folder: string, raw: Uint8Array, date: Date): Promise<void>;
}

export interface MailTransportOptions {
  readonly policy: MailPolicy;
  /** Default: the system resolver. Tests pass their own answers. */
  readonly lookup?: Lookup;
  /** Default: imapflow. Tests pass a stand-in (the mail catcher has no IMAP). */
  readonly imap?: ImapClient;
  /** Time limits in milliseconds (tests shorten them). */
  readonly timeouts?: { readonly connect: number; readonly socket: number };
}

const DEFAULT_TIMEOUTS = { connect: 10_000, socket: 30_000 };

function smtpOptions(
  target: ResolvedTarget,
  server: MailServer,
  heloName: string,
  timeouts: typeof DEFAULT_TIMEOUTS,
) {
  const plain = target.security === 'none';
  return {
    host: target.address,
    port: target.port,
    name: heloName,
    secure: target.security === 'tls',
    requireTLS: target.security === 'starttls',
    ignoreTLS: plain,
    tls: {
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2' as const,
      ...(target.servername === undefined ? {} : { servername: target.servername }),
    },
    auth: { user: server.username, pass: server.password },
    connectionTimeout: timeouts.connect,
    greetingTimeout: timeouts.connect,
    socketTimeout: timeouts.socket,
    dnsTimeout: timeouts.connect,
    // The protocol traffic contains the mail and the credentials: never log it.
    logger: false,
    debug: false,
  };
}

export function createMailTransport(options: MailTransportOptions): MailTransport {
  const lookup = options.lookup ?? systemLookup;
  const imap = options.imap ?? imapflowClient;
  const timeouts = options.timeouts ?? DEFAULT_TIMEOUTS;
  const target = (server: Pick<MailServer, 'host' | 'port' | 'security'>) =>
    resolveTarget(server, options.policy, lookup);
  const secretsOf = (server: MailServer) => [server.username, server.password];

  return {
    checkServer: async (server) => {
      await target(server);
    },

    verifySmtp: async (server, heloName) => {
      const resolved = await target(server);
      const transport = createTransport(smtpOptions(resolved, server, heloName, timeouts));
      try {
        await transport.verify();
      } catch (error) {
        throw smtpFailure(error, secretsOf(server));
      } finally {
        transport.close();
      }
    },

    verifyImap: async (server, folder) => {
      const resolved = await target(server);
      await imap.verify(resolved, server, folder, timeouts);
    },

    send: async (server, heloName, message) => {
      const resolved = await target(server);
      const transport = createTransport(smtpOptions(resolved, server, heloName, timeouts));
      try {
        const info = await transport.sendMail({
          envelope: { from: message.from, to: [...message.to] },
          raw: Buffer.from(message.raw),
        });
        if (info.rejected.length > 0) {
          throw new MailTransportError('recipient_rejected', null, true);
        }
      } catch (error) {
        throw smtpFailure(error, secretsOf(server));
      } finally {
        transport.close();
      }
    },

    appendSent: async (server, folder, raw, date) => {
      const resolved = await target(server);
      await imap.append(resolved, server, folder, raw, date, timeouts);
    },
  };
}

export { MailTransportError };
