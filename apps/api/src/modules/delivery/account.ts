// The mailbox of the workspace (MAIL-01, MAIL-06, SET-09). Passwords are sealed with the kernel's
// keyring at once and never leave the server again: answers, events, audit entries and error
// messages say only whether one is stored (docs/security.md §5). A password stays bound to
// its server: changing host, port or user name needs it to be entered again, so a stored
// password can never be sent to a server it was not typed in for.
import {
  mailEvents,
  type MailAccount,
  type MailAccountTestResponse,
  type MailFailure,
  type SaveMailAccountRequest,
} from '@billjack/contracts';
import {
  domainOf,
  MailTransportError,
  secrets,
  type Ctx,
  type MailServer,
} from '../../kernel/index.ts';
import type { DeliveryDeps } from './deps.ts';
import { hostRejected, invalidField, mailError } from './errors.ts';
import * as repo from './repo.ts';

export const SMTP_PURPOSE = 'mail_account.smtp';
export const IMAP_PURPOSE = 'mail_account.imap';

export function toAccount(row: repo.AccountRow): MailAccount {
  const imap =
    row.imapHost !== null &&
    row.imapPort !== null &&
    row.imapSecurity !== null &&
    row.imapUsername !== null &&
    row.sentFolder !== null
      ? {
          host: row.imapHost,
          port: row.imapPort,
          security: row.imapSecurity,
          username: row.imapUsername,
          sentFolder: row.sentFolder,
        }
      : null;
  return {
    id: row.id,
    fromName: row.fromName,
    fromEmail: row.fromEmail,
    smtp: {
      host: row.smtpHost,
      port: row.smtpPort,
      security: row.smtpSecurity,
      username: row.smtpUsername,
    },
    hasSmtpSecret: row.smtpSecretEnc !== '',
    imap,
    hasImapSecret: row.imapSecretEnc !== null,
    bccSelf: row.bccSelf,
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** `GET /account` – `null` while none is set up. */
export async function getAccount(ctx: Ctx): Promise<MailAccount | null> {
  const row = await repo.findDefaultAccount(ctx);
  return row ? toAccount(row) : null;
}

type ServerFields = { host: string; port: number; username: string };

const sameServer = (before: ServerFields, after: ServerFields): boolean =>
  before.host === after.host && before.port === after.port && before.username === after.username;

async function checkServer(
  deps: DeliveryDeps,
  which: 'smtp' | 'imap',
  server: Pick<MailServer, 'host' | 'port' | 'security'>,
): Promise<void> {
  try {
    await deps.transport.checkServer(server);
  } catch (error) {
    if (error instanceof MailTransportError)
      throw hostRejected({ server: which, reason: error.kind });
    throw error;
  }
}

/** `PUT /account` – creates or replaces the mailbox; clears `verifiedAt`. */
export async function saveAccount(
  ctx: Ctx,
  deps: DeliveryDeps,
  input: SaveMailAccountRequest,
): Promise<MailAccount> {
  const existing = await repo.findDefaultAccount(ctx, { lock: true });

  // A stored password is kept only for the same server and user (see the head of this file).
  const smtpKept =
    existing !== null &&
    sameServer(
      { host: existing.smtpHost, port: existing.smtpPort, username: existing.smtpUsername },
      input.smtp,
    );
  if (input.smtp.password === null && !smtpKept) {
    throw invalidField('smtp.password', 'Enter the password for this server');
  }
  const imapKept =
    input.imap !== null &&
    existing !== null &&
    existing.imapSecretEnc !== null &&
    existing.imapHost !== null &&
    existing.imapPort !== null &&
    existing.imapUsername !== null &&
    sameServer(
      { host: existing.imapHost, port: existing.imapPort, username: existing.imapUsername },
      input.imap,
    );
  if (input.imap !== null && input.imap.password === null && !imapKept) {
    throw invalidField('imap.password', 'Enter the password for this server');
  }

  await checkServer(deps, 'smtp', input.smtp);
  if (input.imap !== null) await checkServer(deps, 'imap', input.imap);

  const smtpSecret =
    input.smtp.password !== null
      ? await secrets.seal(ctx, SMTP_PURPOSE, input.smtp.password)
      : existing
        ? { ciphertext: existing.smtpSecretEnc, keyVersion: existing.smtpKeyVersion }
        : null;
  if (smtpSecret === null)
    throw invalidField('smtp.password', 'Enter the password for this server');

  let imapSecret: { ciphertext: string; keyVersion: number } | null = null;
  if (input.imap !== null) {
    if (input.imap.password !== null) {
      imapSecret = await secrets.seal(ctx, IMAP_PURPOSE, input.imap.password);
    } else if (existing?.imapSecretEnc && existing.imapKeyVersion !== null) {
      imapSecret = { ciphertext: existing.imapSecretEnc, keyVersion: existing.imapKeyVersion };
    }
  }

  const values: repo.AccountValues = {
    fromName: input.fromName,
    fromEmail: input.fromEmail,
    smtpHost: input.smtp.host,
    smtpPort: input.smtp.port,
    smtpSecurity: input.smtp.security,
    smtpUsername: input.smtp.username,
    smtpSecretEnc: smtpSecret.ciphertext,
    smtpKeyVersion: smtpSecret.keyVersion,
    imapHost: input.imap?.host ?? null,
    imapPort: input.imap?.port ?? null,
    imapSecurity: input.imap?.security ?? null,
    imapUsername: input.imap?.username ?? null,
    imapSecretEnc: imapSecret?.ciphertext ?? null,
    imapKeyVersion: imapSecret?.keyVersion ?? null,
    sentFolder: input.imap?.sentFolder ?? null,
    bccSelf: input.bccSelf,
    verifiedAt: null,
  };

  let id = existing?.id ?? null;
  const created = id === null;
  if (id === null) {
    id = await repo.insertDefaultAccount(ctx, values);
    // Another request created the mailbox in the meantime: this save changes it.
    if (id === null) {
      const raced = await repo.findDefaultAccount(ctx, { lock: true });
      if (!raced) throw new Error('Mailbox vanished during save');
      id = raced.id;
      await repo.updateAccount(ctx, id, values);
    }
  } else {
    await repo.updateAccount(ctx, id, values);
  }

  const secretChanged = input.smtp.password !== null || (input.imap?.password ?? null) !== null;
  await ctx.emit(
    mailEvents.MailAccountSaved,
    {
      accountId: id,
      created,
      smtpSecurity: input.smtp.security,
      imapEnabled: input.imap !== null,
      secretChanged,
    },
    {
      entity: { type: 'mail_account', id },
      summary: created
        ? 'E-Mail-Postfach eingerichtet'
        : secretChanged
          ? 'E-Mail-Postfach geändert (mit neuem Passwort)'
          : 'E-Mail-Postfach geändert',
      // Server data only – passwords never appear in the log (docs/security.md §5).
      ...(existing
        ? {
            diff: diffOf(existing, values),
          }
        : {}),
    },
  );
  const saved = await repo.findDefaultAccount(ctx);
  if (!saved) throw new Error('Mailbox vanished after save');
  return toAccount(saved);
}

const AUDITED = [
  'fromName',
  'fromEmail',
  'smtpHost',
  'smtpPort',
  'smtpSecurity',
  'smtpUsername',
  'imapHost',
  'imapPort',
  'imapSecurity',
  'imapUsername',
  'sentFolder',
  'bccSelf',
] as const;

function diffOf(
  before: repo.AccountRow,
  after: repo.AccountValues,
): Record<string, { from: unknown; to: unknown }> {
  const diff: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of AUDITED) {
    const from = before[key];
    const to = after[key] ?? null;
    if (from !== to) diff[key] = { from, to };
  }
  return diff;
}

/** The password of a server, or `secret_unreadable` (e.g. the master key changed). */
export async function openPassword(
  ctx: Ctx,
  purpose: string,
  ciphertext: string,
  keyVersion: number,
): Promise<string> {
  try {
    return await secrets.open(ctx, purpose, { ciphertext, keyVersion });
  } catch {
    throw new MailTransportError('secret_unreadable', null, true);
  }
}

export async function smtpServerOf(ctx: Ctx, row: repo.AccountRow): Promise<MailServer> {
  return {
    host: row.smtpHost,
    port: row.smtpPort,
    security: row.smtpSecurity,
    username: row.smtpUsername,
    password: await openPassword(ctx, SMTP_PURPOSE, row.smtpSecretEnc, row.smtpKeyVersion),
  };
}

/** `null` without IMAP. */
export async function imapServerOf(
  ctx: Ctx,
  row: repo.AccountRow,
): Promise<{ server: MailServer; folder: string } | null> {
  if (
    row.imapHost === null ||
    row.imapPort === null ||
    row.imapSecurity === null ||
    row.imapUsername === null ||
    row.imapSecretEnc === null ||
    row.imapKeyVersion === null ||
    row.sentFolder === null
  ) {
    return null;
  }
  return {
    server: {
      host: row.imapHost,
      port: row.imapPort,
      security: row.imapSecurity,
      username: row.imapUsername,
      password: await openPassword(ctx, IMAP_PURPOSE, row.imapSecretEnc, row.imapKeyVersion),
    },
    folder: row.sentFolder,
  };
}

async function attempt(run: () => Promise<void>): Promise<MailFailure | null> {
  try {
    await run();
    return null;
  } catch (error) {
    if (error instanceof MailTransportError) return error.toFailure();
    return { kind: 'unknown', detail: null };
  }
}

/**
 * `POST /account/test` – signs in at SMTP (and IMAP, checking the sent folder). Success marks
 * the mailbox verified, a failure clears the mark. Sends no mail.
 */
export async function testAccount(ctx: Ctx, deps: DeliveryDeps): Promise<MailAccountTestResponse> {
  const row = await repo.findDefaultAccount(ctx, { lock: true });
  if (!row) throw mailError(409, 'MAIL_ACCOUNT_MISSING', 'There is no mailbox yet');

  const heloName = domainOf(row.fromEmail);
  const smtpFailure = await attempt(async () => {
    await deps.transport.verifySmtp(await smtpServerOf(ctx, row), heloName);
  });
  let imapFailure: MailFailure | null = null;
  const imapEnabled = row.imapHost !== null;
  if (imapEnabled) {
    imapFailure = await attempt(async () => {
      const imap = await imapServerOf(ctx, row);
      if (imap) await deps.transport.verifyImap(imap.server, imap.folder);
    });
  }
  const ok = smtpFailure === null && imapFailure === null;
  await repo.setVerifiedAt(ctx, row.id, ok ? ctx.clock.now() : null);
  await ctx.emit(
    mailEvents.MailAccountTested,
    {
      accountId: row.id,
      ok,
      smtpFailure: smtpFailure?.kind ?? null,
      imapFailure: imapFailure?.kind ?? null,
    },
    {
      entity: { type: 'mail_account', id: row.id },
      summary: ok
        ? 'E-Mail-Postfach erfolgreich getestet'
        : 'Test des E-Mail-Postfachs fehlgeschlagen',
    },
  );
  const saved = await repo.findDefaultAccount(ctx);
  if (!saved) throw new Error('Mailbox vanished during the test');
  return {
    ok,
    smtp: { ok: smtpFailure === null, failure: smtpFailure },
    imap: imapEnabled ? { ok: imapFailure === null, failure: imapFailure } : null,
    account: toAccount(saved),
  };
}
