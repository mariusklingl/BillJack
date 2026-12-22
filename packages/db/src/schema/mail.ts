// Tables of the delivery module (docs/data-model.md §2). Only
// `apps/api/src/modules/delivery` reads and writes them.
// - `mail_accounts`: the mailbox of a workspace. Passwords only sealed by the kernel's keyring
//   (AES-256-GCM, bound to workspace and purpose, docs/security.md §5).
// - `mail_messages`: every document sent, with what was sent. 🔒 Recipients, text and
//   attachment never change; once `sent` or `failed` nothing changes, and no row is ever deleted
//   (migration 0016_mail_guards, R-GOBD-01, R-GOBD-04: business letters 6 years).
import {
  MAIL_ARCHIVE_STATES,
  MAIL_ENTITY_TYPES,
  MAIL_FAILURE_KINDS,
  MAIL_MESSAGE_STATUSES,
  MAIL_SECURITY_MODES,
  MAX_MAIL_ATTEMPTS,
  MAX_MAIL_RECIPIENTS,
} from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, instant, tenantPolicy, updatedAt } from './_shared.ts';
import { users, workspaces } from './identity.ts';
import { files } from './kernel.ts';

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id);

const list = (values: readonly (string | number)[]) =>
  sql.raw(
    values.map((value) => (typeof value === 'number' ? String(value) : `'${value}'`)).join(', '),
  );

export const mailAccounts = pgTable(
  'mail_accounts',
  {
    id: id(),
    workspaceId: workspaceId(),
    /** The one mailbox the interface maintains; the table allows more for later. */
    isDefault: boolean('is_default').notNull().default(true),
    fromName: text('from_name').notNull(),
    fromEmail: text('from_email').notNull(),

    smtpHost: text('smtp_host').notNull(),
    smtpPort: integer('smtp_port').notNull(),
    smtpSecurity: text('smtp_security', { enum: MAIL_SECURITY_MODES }).notNull(),
    smtpUsername: text('smtp_username').notNull(),
    /** Sealed password (`kernel/crypto`), never returned. */
    smtpSecretEnc: text('smtp_secret_enc').notNull(),
    smtpKeyVersion: integer('smtp_key_version').notNull(),

    /** IMAP is optional: all of these are set, or none. */
    imapHost: text('imap_host'),
    imapPort: integer('imap_port'),
    imapSecurity: text('imap_security', { enum: MAIL_SECURITY_MODES }),
    imapUsername: text('imap_username'),
    imapSecretEnc: text('imap_secret_enc'),
    imapKeyVersion: integer('imap_key_version'),
    sentFolder: text('sent_folder'),

    /** MAIL-06: a copy to the own address. */
    bccSelf: boolean('bcc_self').notNull().default(false),
    /** The last connection test succeeded; cleared by every change and by a failed test. */
    verifiedAt: instant('verified_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('mail_accounts_workspace_default_unique')
      .on(t.workspaceId)
      .where(sql`${t.isDefault}`),
    index('mail_accounts_workspace_idx').on(t.workspaceId),
    check('mail_accounts_smtp_port_check', sql`${t.smtpPort} between 1 and 65535`),
    check(
      'mail_accounts_smtp_security_check',
      sql`${t.smtpSecurity} in (${list(MAIL_SECURITY_MODES)})`,
    ),
    check('mail_accounts_smtp_key_check', sql`${t.smtpKeyVersion} >= 1`),
    check(
      'mail_accounts_from_email_check',
      sql`${t.fromEmail} ~ '^[^@[:space:]]+@[^@[:space:]]+$'`,
    ),
    // One line each: nothing that could end up in a header may contain a line break.
    check(
      'mail_accounts_one_line_check',
      sql`${t.fromName} !~ '[[:cntrl:]]' and ${t.smtpHost} !~ '[[:cntrl:][:space:]]'
        and (${t.imapHost} is null or ${t.imapHost} !~ '[[:cntrl:][:space:]]')
        and (${t.sentFolder} is null or ${t.sentFolder} !~ '[[:cntrl:]]')`,
    ),
    // IMAP comes complete or not at all (a CHECK passes on NULL, so both branches say it).
    check(
      'mail_accounts_imap_check',
      sql`(${t.imapHost} is null and ${t.imapPort} is null and ${t.imapSecurity} is null
            and ${t.imapUsername} is null and ${t.imapSecretEnc} is null
            and ${t.imapKeyVersion} is null and ${t.sentFolder} is null)
        or (${t.imapHost} is not null and ${t.imapPort} is not null
            and ${t.imapSecurity} is not null and ${t.imapUsername} is not null
            and ${t.imapSecretEnc} is not null and ${t.imapKeyVersion} is not null
            and ${t.sentFolder} is not null
            and ${t.imapPort} between 1 and 65535 and ${t.imapKeyVersion} >= 1
            and ${t.imapSecurity} in (${list(MAIL_SECURITY_MODES)}))`,
    ),
    tenantPolicy(),
  ],
);

export const mailMessages = pgTable(
  'mail_messages',
  {
    id: id(),
    workspaceId: workspaceId(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => mailAccounts.id),
    /** The document; no foreign key, the type says which table (only `invoice` so far). */
    entityType: text('entity_type', { enum: MAIL_ENTITY_TYPES }).notNull(),
    entityId: uuid('entity_id').notNull(),
    /** "Send again": the message this one repeats. */
    resendOfId: uuid('resend_of_id').references((): AnyPgColumn => mailMessages.id),
    status: text('status', { enum: MAIL_MESSAGE_STATUSES }).notNull().default('queued'),

    /** Sender as it was when queued – a later change of the mailbox does not alter the letter. */
    fromName: text('from_name').notNull(),
    fromEmail: text('from_email').notNull(),
    toAddresses: text('to_addresses').array().notNull(),
    ccAddresses: text('cc_addresses')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    bccAddresses: text('bcc_addresses')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    subject: text('subject').notNull(),
    bodyText: text('body_text').notNull(),

    /** The stored document attached – exactly these bytes (hash), R-RE-05. */
    attachmentFileId: uuid('attachment_file_id')
      .notNull()
      .references(() => files.id),
    attachmentName: text('attachment_name').notNull(),
    attachmentSizeBytes: bigint('attachment_size_bytes', { mode: 'number' }).notNull(),
    attachmentSha256: text('attachment_sha256').notNull(),

    /** `Message-ID` header, fixed when queued: every attempt sends the same message. */
    messageIdHeader: text('message_id_header').notNull(),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: instant('next_attempt_at'),
    lastFailureKind: text('last_failure_kind', { enum: MAIL_FAILURE_KINDS }),
    /** Server answer, shortened and cleaned of credentials (≤ 300 characters). */
    lastFailureDetail: text('last_failure_detail'),
    sentAt: instant('sent_at'),
    failedAt: instant('failed_at'),
    archiveState: text('archive_state', { enum: MAIL_ARCHIVE_STATES }),

    /** R-GOBD-04: business letters 6 years from the end of the year they were sent in. */
    retentionClass: text('retention_class').notNull().default('business_letter'),
    retainUntil: date('retain_until', { mode: 'string' }),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('mail_messages_workspace_entity_idx').on(
      t.workspaceId,
      t.entityType,
      t.entityId,
      t.createdAt,
    ),
    index('mail_messages_workspace_status_idx').on(t.workspaceId, t.status),
    index('mail_messages_account_idx').on(t.accountId),
    index('mail_messages_resend_of_idx').on(t.resendOfId),
    uniqueIndex('mail_messages_message_id_unique').on(t.workspaceId, t.messageIdHeader),
    check('mail_messages_status_check', sql`${t.status} in (${list(MAIL_MESSAGE_STATUSES)})`),
    check('mail_messages_entity_type_check', sql`${t.entityType} in (${list(MAIL_ENTITY_TYPES)})`),
    check(
      'mail_messages_recipients_check',
      sql`cardinality(${t.toAddresses}) >= 1
        and cardinality(${t.toAddresses}) + cardinality(${t.ccAddresses})
            + cardinality(${t.bccAddresses}) <= ${sql.raw(String(MAX_MAIL_RECIPIENTS))}
        and array_position(${t.toAddresses}, null) is null
        and array_position(${t.ccAddresses}, null) is null
        and array_position(${t.bccAddresses}, null) is null`,
    ),
    // Header injection (docs/security.md §6): nothing of a header contains a line break.
    check(
      'mail_messages_one_line_check',
      sql`${t.subject} !~ '[[:cntrl:]]' and ${t.fromName} !~ '[[:cntrl:]]'
        and ${t.fromEmail} !~ '[[:cntrl:][:space:]]'
        and array_to_string(${t.toAddresses} || ${t.ccAddresses} || ${t.bccAddresses}, ',')
            !~ '[[:cntrl:][:space:]]'
        and ${t.attachmentName} !~ '[[:cntrl:]]'`,
    ),
    check('mail_messages_sha256_check', sql`${t.attachmentSha256} ~ '^[0-9a-f]{64}$'`),
    check('mail_messages_size_check', sql`${t.attachmentSizeBytes} >= 0`),
    check(
      'mail_messages_attempts_check',
      sql`${t.attempts} between 0 and ${sql.raw(String(MAX_MAIL_ATTEMPTS))}`,
    ),
    check(
      'mail_messages_failure_kind_check',
      sql`${t.lastFailureKind} is null or ${t.lastFailureKind} in (${list(MAIL_FAILURE_KINDS)})`,
    ),
    check(
      'mail_messages_failure_detail_check',
      sql`${t.lastFailureDetail} is null
        or (${t.lastFailureKind} is not null and char_length(${t.lastFailureDetail}) <= 300)`,
    ),
    check(
      'mail_messages_archive_check',
      sql`${t.archiveState} is null or ${t.archiveState} in (${list(MAIL_ARCHIVE_STATES)})`,
    ),
    check('mail_messages_resend_check', sql`${t.resendOfId} is null or ${t.resendOfId} <> ${t.id}`),
    // Each state has exactly what belongs to it (NULL-safe: every branch names what is set).
    check(
      'mail_messages_state_check',
      sql`(${t.status} = 'queued' and ${t.sentAt} is null and ${t.failedAt} is null
            and ${t.archiveState} is null and ${t.retainUntil} is null)
        or (${t.status} = 'sent' and ${t.sentAt} is not null and ${t.failedAt} is null
            and ${t.archiveState} is not null and ${t.retainUntil} is not null
            and ${t.nextAttemptAt} is null and ${t.attempts} >= 1)
        or (${t.status} = 'failed' and ${t.failedAt} is not null and ${t.sentAt} is null
            and ${t.archiveState} is null and ${t.lastFailureKind} is not null
            and ${t.nextAttemptAt} is null)`,
    ),
    tenantPolicy(),
  ],
);
