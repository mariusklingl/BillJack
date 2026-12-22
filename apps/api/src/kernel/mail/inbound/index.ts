// Reading the workspace's mailbox (MAIL-08) – only reading. The connection goes
// through the same checks as sending (`resolveTarget`: no internal addresses, allowed ports,
// encryption), then every folder is opened read-only and read from the stored UID on.
import { resolveTarget, systemLookup, type Lookup } from '../target.ts';
import type { MailPolicy } from '../policy.ts';
import type { MailServer } from '../transport.ts';
import {
  COLLECT_LIMITS,
  readFolder,
  type CollectLimits,
  type FolderCursor,
  type FolderResult,
} from './collect.ts';
import { imapflowReader, type ImapReader } from './reader.ts';

export interface MailInbox {
  /**
   * Signs in once and reads every folder from its cursor (`null`: first read – only notes where
   * the folder stands). Throws `MailTransportError`; a failure in one folder ends the whole read.
   */
  read(
    server: MailServer,
    folders: readonly { readonly folder: string; readonly cursor: FolderCursor | null }[],
  ): Promise<FolderResult[]>;
}

export interface MailInboxOptions {
  readonly policy: MailPolicy;
  /** Default: the system resolver. */
  readonly lookup?: Lookup;
  /** Default: imapflow. Tests pass the in-memory stand-in. */
  readonly reader?: ImapReader;
  readonly timeouts?: { readonly connect: number; readonly socket: number };
  readonly limits?: CollectLimits;
}

const DEFAULT_TIMEOUTS = { connect: 10_000, socket: 60_000 };

export function createMailInbox(options: MailInboxOptions): MailInbox {
  const lookup = options.lookup ?? systemLookup;
  const reader = options.reader ?? imapflowReader;
  const timeouts = options.timeouts ?? DEFAULT_TIMEOUTS;
  const limits = options.limits ?? COLLECT_LIMITS;
  return {
    read: async (server, folders) => {
      const target = await resolveTarget(server, options.policy, lookup);
      return reader.session(target, server, timeouts, async (session) => {
        const budget = { remaining: limits.bytesPerRun };
        const results: FolderResult[] = [];
        for (const { folder, cursor } of folders) {
          results.push(await readFolder(session, folder, cursor, budget, limits));
        }
        return results;
      });
    },
  };
}

export {
  COLLECT_LIMITS,
  type CollectLimits,
  type FolderCursor,
  type FolderResult,
  type InboundAttachment,
  type InboundMail,
} from './collect.ts';
export type {
  ImapEnvelope,
  ImapFolderState,
  ImapListedMessage,
  ImapReader,
  ImapReadSession,
} from './reader.ts';
export { planAttachments, type AttachmentPlan, type MimeNode } from './structure.ts';
