// The passwords of the mailbox, sealed (`account.ts`) – announced so `reseal` reaches them after a
// key change.
import { schema } from '@billjack/db';
import { defineSealedColumn } from '../../kernel/index.ts';
import { IMAP_PURPOSE, SMTP_PURPOSE } from './account.ts';

const accounts = schema.mailAccounts;

export const deliverySecrets = [
  defineSealedColumn({
    name: 'delivery.smtp_password',
    purpose: SMTP_PURPOSE,
    table: accounts,
    id: accounts.id,
    workspaceId: accounts.workspaceId,
    ciphertext: accounts.smtpSecretEnc,
    keyVersion: accounts.smtpKeyVersion,
  }),
  defineSealedColumn({
    name: 'delivery.imap_password',
    purpose: IMAP_PURPOSE,
    table: accounts,
    id: accounts.id,
    workspaceId: accounts.workspaceId,
    ciphertext: accounts.imapSecretEnc,
    keyVersion: accounts.imapKeyVersion,
  }),
];
