// Test helpers of the mail transport: a mail catcher (Mailpit, the image of the dev environment)
// in Docker, its HTTP API to read what arrived, and an IMAP stand-in – Mailpit has no IMAP.
// Used by `*.integration.test.ts` only.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { MailTransportError } from './failure.ts';
import type { ImapClient } from './imap.ts';
import type { MailPolicy } from './policy.ts';
import type { ResolvedTarget } from './target.ts';

const REPO_ROOT = path.join(import.meta.dirname, '..', '..', '..', '..', '..');
const COMPOSE_FILE = path.join(REPO_ROOT, 'infra', 'docker-compose.dev.yml');

/** The Mailpit image of the dev environment, so tests and development never drift apart. */
export function mailpitImage(): string {
  const match = /image:\s*(axllent\/mailpit:\S+)/.exec(readFileSync(COMPOSE_FILE, 'utf8'));
  if (!match?.[1]) throw new Error(`No mailpit image found in ${COMPOSE_FILE}`);
  return match[1];
}

/** Private targets allowed – what development and tests set with `MAIL_ALLOW_PRIVATE_HOSTS`. */
export const TEST_MAIL_POLICY: MailPolicy = {
  allowPrivateHosts: true,
  allowedPorts: [465, 587, 993],
};

export interface MailpitMessageSummary {
  readonly ID: string;
  readonly Subject: string;
  readonly To: readonly { readonly Address: string }[];
  readonly Cc: readonly { readonly Address: string }[] | null;
  readonly Bcc: readonly { readonly Address: string }[] | null;
  readonly Attachments: number;
}

export interface Mailpit {
  /** The SMTP port on the host (no TLS, any user and password accepted). */
  readonly smtpHost: string;
  readonly smtpPort: number;
  messages(): Promise<MailpitMessageSummary[]>;
  /** The raw message as received, headers included. */
  raw(id: string): Promise<string>;
  /** The bytes of every attachment of a message. */
  attachments(id: string): Promise<{ name: string; bytes: Uint8Array }[]>;
  clear(): Promise<void>;
  stop(): Promise<void>;
}

export async function startMailpit(): Promise<Mailpit> {
  const container: StartedTestContainer = await new GenericContainer(mailpitImage())
    .withEnvironment({ MP_SMTP_AUTH_ACCEPT_ANY: '1', MP_SMTP_AUTH_ALLOW_INSECURE: '1' })
    .withExposedPorts(1025, 8025)
    .withWaitStrategy(Wait.forListeningPorts())
    .start();
  // The loopback address itself, so the target check sees it without a lookup.
  const smtpHost = '127.0.0.1';
  const api = `http://${smtpHost}:${String(container.getMappedPort(8025))}/api/v1`;
  const json = async (url: string): Promise<unknown> => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Mailpit answered ${String(response.status)}`);
    return response.json();
  };
  return {
    smtpHost,
    smtpPort: container.getMappedPort(1025),
    messages: async () =>
      ((await json(`${api}/messages`)) as { messages: MailpitMessageSummary[] }).messages,
    raw: async (id) => (await fetch(`${api}/message/${id}/raw`)).text(),
    attachments: async (id) => {
      const message = (await json(`${api}/message/${id}`)) as {
        Attachments: { PartID: string; FileName: string }[];
      };
      const result: { name: string; bytes: Uint8Array }[] = [];
      for (const part of message.Attachments) {
        const response = await fetch(`${api}/message/${id}/part/${part.PartID}`);
        result.push({ name: part.FileName, bytes: new Uint8Array(await response.arrayBuffer()) });
      }
      return result;
    },
    clear: async () => {
      await fetch(`${api}/messages`, { method: 'DELETE' });
    },
    stop: async () => {
      await container.stop();
    },
  };
}

export interface RecordingImap extends ImapClient {
  /** Every append: target, folder and bytes. */
  readonly appended: { target: ResolvedTarget; folder: string; raw: Uint8Array }[];
  /** Every verify call. */
  readonly verified: { target: ResolvedTarget; folder: string; username: string }[];
  /** The next calls throw this while set. */
  fail: MailTransportError | null;
}

/** An IMAP stand-in that records and can be made to fail. */
export function createRecordingImap(): RecordingImap {
  const imap: RecordingImap = {
    appended: [],
    verified: [],
    fail: null,
    verify: (target, credentials, folder) => {
      if (imap.fail) return Promise.reject(imap.fail);
      imap.verified.push({ target, folder, username: credentials.username });
      return Promise.resolve();
    },
    append: (target, _credentials, folder, raw) => {
      if (imap.fail) return Promise.reject(imap.fail);
      imap.appended.push({ target, folder, raw });
      return Promise.resolve();
    },
  };
  return imap;
}

export { MailTransportError };
