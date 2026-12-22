// What the delivery module gets from outside: the mail transport (kernel/mail). Exchangeable, so
// tests reach a mail catcher on a private address and replace IMAP with a stand-in. The default
// is built on first use from the same `MAIL_*` variables `env.ts` checks at start-up.
import { createMailTransport, mailPolicyFromEnv, type MailTransport } from '../../kernel/index.ts';

export interface DeliveryDeps {
  readonly transport: MailTransport;
}

let defaultTransport: MailTransport | undefined;

function transportFromEnv(): MailTransport {
  defaultTransport ??= createMailTransport({ policy: mailPolicyFromEnv(process.env).policy });
  return defaultTransport;
}

export const defaultDeps: DeliveryDeps = {
  get transport() {
    return transportFromEnv();
  },
};
