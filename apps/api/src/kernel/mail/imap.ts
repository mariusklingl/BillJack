// The IMAP side behind a narrow interface: sign in, check a folder, append a message. The real
// driver is imapflow; tests use a stand-in, because the mail catcher (Mailpit) has no IMAP.
import { ImapFlow } from 'imapflow';
import { imapFailure } from './failure.ts';
import type { ResolvedTarget } from './target.ts';

export interface ImapCredentials {
  readonly username: string;
  readonly password: string;
}

export interface ImapTimeouts {
  readonly connect: number;
  readonly socket: number;
}

export interface ImapClient {
  /** Signs in and checks that `folder` exists. Throws `MailTransportError`. */
  verify(
    target: ResolvedTarget,
    credentials: ImapCredentials,
    folder: string,
    timeouts: ImapTimeouts,
  ): Promise<void>;
  /** Appends `raw` to `folder`, flagged `\Seen`. Throws `MailTransportError`. */
  append(
    target: ResolvedTarget,
    credentials: ImapCredentials,
    folder: string,
    raw: Uint8Array,
    date: Date,
    timeouts: ImapTimeouts,
  ): Promise<void>;
}

/**
 * An imapflow client towards exactly the checked address, with verified certificates, time limits
 * and no protocol logging – also used by the inbox reader (`inbound/`).
 */
export function connectImap(
  target: ResolvedTarget,
  credentials: ImapCredentials,
  timeouts: ImapTimeouts,
): ImapFlow {
  return new ImapFlow({
    host: target.address,
    port: target.port,
    secure: target.security === 'tls',
    // STARTTLS is required, never opportunistic; `none` only reaches here for a private
    // mail catcher (`resolveTarget`).
    doSTARTTLS:
      target.security === 'starttls' ? true : target.security === 'none' ? false : undefined,
    ...(target.servername === undefined ? {} : { servername: target.servername }),
    tls: {
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2',
      ...(target.servername === undefined ? {} : { servername: target.servername }),
    },
    auth: { user: credentials.username, pass: credentials.password },
    // Tell the server no more than the name (no version, no operating system).
    clientInfo: { name: 'BillJack' },
    // Protocol traffic contains the credentials and the mail: never log it.
    logger: false,
    emitLogs: false,
    disableAutoIdle: true,
    disableCompression: true,
    connectionTimeout: timeouts.connect,
    greetingTimeout: timeouts.connect,
    socketTimeout: timeouts.socket,
  });
}

async function withSession(
  target: ResolvedTarget,
  credentials: ImapCredentials,
  timeouts: ImapTimeouts,
  work: (client: ImapFlow) => Promise<void>,
): Promise<void> {
  const client = connectImap(target, credentials, timeouts);
  // Without a listener an 'error' event would crash the process.
  client.on('error', () => undefined);
  const secrets = [credentials.username, credentials.password];
  try {
    await client.connect();
    await work(client);
    await client.logout();
  } catch (error) {
    client.close();
    throw imapFailure(error, secrets);
  }
}

export const imapflowClient: ImapClient = {
  verify: (target, credentials, folder, timeouts) =>
    withSession(target, credentials, timeouts, async (client) => {
      await client.status(folder, { messages: true });
    }),
  append: (target, credentials, folder, raw, date, timeouts) =>
    withSession(target, credentials, timeouts, async (client) => {
      const result = await client.append(folder, Buffer.from(raw), ['\\Seen'], date);
      if (result === false)
        throw Object.assign(new Error('append refused'), { responseStatus: 'NO' });
    }),
};
