// What the inbox module gets from outside: the read-only mailbox reader (kernel/mail/inbound).
// Exchangeable, so tests use the in-memory IMAP stand-in. The default is built on first use from
// the same `MAIL_*` variables `env.ts` checks at start-up – the same rules as sending.
import { createMailInbox, mailPolicyFromEnv, type MailInbox } from '../../kernel/index.ts';

export interface InboxDeps {
  readonly inbox: MailInbox;
}

let defaultInbox: MailInbox | undefined;

export const defaultDeps: InboxDeps = {
  get inbox() {
    defaultInbox ??= createMailInbox({ policy: mailPolicyFromEnv(process.env).policy });
    return defaultInbox;
  },
};
