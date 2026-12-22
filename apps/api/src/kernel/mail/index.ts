// What modules use from the mail transport of the workspaces.
export {
  composeMessage,
  domainOf,
  oneLine,
  type ComposedMessage,
  type OutgoingMessage,
} from './compose.ts';
export { cleanDetail, MailTransportError } from './failure.ts';
export type { ImapClient, ImapCredentials, ImapTimeouts } from './imap.ts';
export { mailPolicyFromEnv, STRICT_MAIL_POLICY, type MailPolicy } from './policy.ts';
export { isInternalAddress, resolveTarget, type Lookup, type ResolvedTarget } from './target.ts';
export {
  createMailTransport,
  type MailServer,
  type MailTransport,
  type MailTransportOptions,
} from './transport.ts';
export {
  createMailInbox,
  type FolderCursor,
  type FolderResult,
  type ImapReader,
  type InboundAttachment,
  type InboundMail,
  type MailInbox,
  type MailInboxOptions,
} from './inbound/index.ts';
