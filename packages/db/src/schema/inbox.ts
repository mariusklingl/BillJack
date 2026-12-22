// Tables of the inbox (MAIL-08, RCP-15). Only `apps/api/src/modules/inbox`
// reads and writes them.
// - `inbound_mailboxes`: which folders of the workspace's mailbox (`mail_accounts`, IMAP) are read,
//   whether and how often, and how the last read went. The credentials stay in `mail_accounts`.
// - `inbound_folder_cursors`: per folder the UIDVALIDITY and the highest UID already read – BillJack
//   never marks, moves or deletes a mail, so this is how it knows what is new.
// - `inbound_messages`: one row per mail read. 🔒 Never changed, never deleted; of the mail only the
//   sender address, the shortened subject and the date (data minimisation – no text, no headers).
//   Unique per folder position (mailbox, folder, UIDVALIDITY, UID) and per `Message-ID`, so a second
//   read creates nothing.
// - `inbound_attachments`: one row per attachment – taken (stored file, later a receipt draft) or
//   skipped with its reason. 🔒 Only the state moves on (migration `inbox_guards`).
import {
  E_INVOICE_READ_FINDINGS,
  E_INVOICE_SYNTAXES,
  INBOX_AI_READINGS,
  INBOX_FILE_NAME_MAX,
  INBOX_FILTERED_SUBJECT_MAX,
  INBOX_INTERVALS,
  INBOX_ITEM_STATES,
  INBOX_MAX_FOLDERS,
  INBOX_SENDER_FILTERS,
  INBOX_SKIP_REASONS,
  INBOX_SUBJECT_MAX,
  MAIL_FAILURE_KINDS,
} from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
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
import { mailAccounts } from './mail.ts';

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id);

const list = (values: readonly (string | number)[]) =>
  sql.raw(
    values.map((value) => (typeof value === 'number' ? String(value) : `'${value}'`)).join(', '),
  );

/** IMAP UIDs and UIDVALIDITY are unsigned 32-bit numbers. */
const UID_MAX = 4_294_967_295;

export const inboundMailboxes = pgTable(
  'inbound_mailboxes',
  {
    id: id(),
    workspaceId: workspaceId(),
    /** The mailbox whose IMAP access is used (credentials stay there, sealed). */
    accountId: uuid('account_id')
      .notNull()
      .references(() => mailAccounts.id),
    enabled: boolean('enabled').notNull().default(false),
    folders: text('folders').array().notNull(),
    intervalMinutes: integer('interval_minutes').notNull().default(15),
    /** `all` or `known_contacts`: whether mails of senders that are no contact become entries. */
    senderFilter: text('sender_filter', { enum: INBOX_SENDER_FILTERS }).notNull().default('all'),
    /** Mails the sender filter held back in the last successful run. */
    lastRunFiltered: integer('last_run_filtered').notNull().default(0),
    /** Mails over the limit per sender left in the mailbox by the last successful run. */
    lastRunDeferred: integer('last_run_deferred').notNull().default(0),
    /** "Jetzt abrufen" was asked for and the run has not ended yet. */
    fetchRequestedAt: instant('fetch_requested_at'),
    lastFetchAt: instant('last_fetch_at'),
    lastSuccessAt: instant('last_success_at'),
    lastFailureKind: text('last_failure_kind', { enum: MAIL_FAILURE_KINDS }),
    /** Server answer, shortened and cleaned of credentials (≤ 300 characters). */
    lastFailureDetail: text('last_failure_detail'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('inbound_mailboxes_account_unique').on(t.workspaceId, t.accountId),
    check(
      'inbound_mailboxes_folders_check',
      sql`cardinality(${t.folders}) between 1 and ${sql.raw(String(INBOX_MAX_FOLDERS))}
        and array_position(${t.folders}, null) is null
        and array_to_string(${t.folders}, '/') !~ '[[:cntrl:]]'`,
    ),
    check(
      'inbound_mailboxes_interval_check',
      sql`${t.intervalMinutes} in (${list(INBOX_INTERVALS)})`,
    ),
    check(
      'inbound_mailboxes_sender_filter_check',
      sql`${t.senderFilter} in (${list(INBOX_SENDER_FILTERS)})`,
    ),
    check(
      'inbound_mailboxes_last_run_check',
      sql`${t.lastRunFiltered} >= 0 and ${t.lastRunDeferred} >= 0`,
    ),
    check(
      'inbound_mailboxes_failure_check',
      sql`(${t.lastFailureKind} is null and ${t.lastFailureDetail} is null)
        or (${t.lastFailureKind} is not null
            and ${t.lastFailureKind} in (${list(MAIL_FAILURE_KINDS)})
            and (${t.lastFailureDetail} is null or char_length(${t.lastFailureDetail}) <= 300))`,
    ),
    tenantPolicy(),
  ],
);

export const inboundFolderCursors = pgTable(
  'inbound_folder_cursors',
  {
    id: id(),
    workspaceId: workspaceId(),
    mailboxId: uuid('mailbox_id')
      .notNull()
      .references(() => inboundMailboxes.id),
    folder: text('folder').notNull(),
    /** Hash of host, port and user name: another server starts the folder anew. */
    serverKey: text('server_key').notNull(),
    uidValidity: bigint('uid_validity', { mode: 'number' }).notNull(),
    /** Every UID up to this one was read. */
    lastUid: bigint('last_uid', { mode: 'number' }).notNull(),
    /**
     * The lowest UID of a mail held back by the limit per sender: a later run reads the folder
     * again from here, so no mail is skipped for good. `null`: nothing waits.
     */
    retryFromUid: bigint('retry_from_uid', { mode: 'number' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('inbound_folder_cursors_folder_unique').on(t.workspaceId, t.mailboxId, t.folder),
    check(
      'inbound_folder_cursors_uid_check',
      sql`${t.uidValidity} between 1 and ${sql.raw(String(UID_MAX))}
        and ${t.lastUid} between 0 and ${sql.raw(String(UID_MAX))}
        and (${t.retryFromUid} is null
             or ${t.retryFromUid} between 1 and ${sql.raw(String(UID_MAX))})`,
    ),
    check('inbound_folder_cursors_server_key_check', sql`${t.serverKey} ~ '^[0-9a-f]{64}$'`),
    tenantPolicy(),
  ],
);

export const inboundMessages = pgTable(
  'inbound_messages',
  {
    id: id(),
    workspaceId: workspaceId(),
    mailboxId: uuid('mailbox_id')
      .notNull()
      .references(() => inboundMailboxes.id),
    folder: text('folder').notNull(),
    uidValidity: bigint('uid_validity', { mode: 'number' }).notNull(),
    uid: bigint('uid', { mode: 'number' }).notNull(),
    /** `Message-ID` header without angle brackets; `null` when the mail has none. */
    messageIdHeader: text('message_id_header'),
    fromAddress: text('from_address'),
    subject: text('subject'),
    /** The `Date` header; `null` when missing or unreadable. */
    sentAt: instant('sent_at'),
    receivedAt: instant('received_at').notNull(),
    /**
     * `taken`: its attachments became entries. `filtered`: the sender filter held it back – no
     * attachments, no sender address, only its domain and a short subject.
     */
    disposition: text('disposition', { enum: ['taken', 'filtered'] })
      .notNull()
      .default('taken'),
    /** The domain of the sender address (lower case). */
    senderDomain: text('sender_domain'),
    /** The sender address was stored at a contact when the mail was read. */
    senderKnown: boolean('sender_known').notNull().default(false),
    /** That contact, when exactly one has the address. No foreign key: contacts are not deleted. */
    senderContactId: uuid('sender_contact_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('inbound_messages_position_unique').on(
      t.workspaceId,
      t.mailboxId,
      t.folder,
      t.uidValidity,
      t.uid,
    ),
    uniqueIndex('inbound_messages_message_id_unique')
      .on(t.workspaceId, t.messageIdHeader)
      .where(sql`${t.messageIdHeader} is not null`),
    index('inbound_messages_workspace_received_idx').on(t.workspaceId, t.receivedAt),
    check(
      'inbound_messages_uid_check',
      sql`${t.uidValidity} between 1 and ${sql.raw(String(UID_MAX))}
        and ${t.uid} between 1 and ${sql.raw(String(UID_MAX))}`,
    ),
    check(
      'inbound_messages_text_check',
      sql`${t.folder} !~ '[[:cntrl:]]'
        and (${t.subject} is null
             or (char_length(${t.subject}) <= ${sql.raw(String(INBOX_SUBJECT_MAX))}
                 and ${t.subject} !~ '[[:cntrl:]]'))
        and (${t.fromAddress} is null
             or (char_length(${t.fromAddress}) <= 254
                 and ${t.fromAddress} !~ '[[:cntrl:][:space:]]'))
        and (${t.messageIdHeader} is null
             or (char_length(${t.messageIdHeader}) between 1 and 300
                 and ${t.messageIdHeader} !~ '[[:cntrl:][:space:]]'))
        and (${t.senderDomain} is null
             or (char_length(${t.senderDomain}) between 1 and 253
                 and ${t.senderDomain} !~ '[[:cntrl:][:space:]@]'))`,
    ),
    check(
      'inbound_messages_disposition_check',
      sql`${t.disposition} = 'taken'
        or (${t.disposition} = 'filtered' and ${t.fromAddress} is null and not ${t.senderKnown}
            and ${t.senderContactId} is null
            and (${t.subject} is null
                 or char_length(${t.subject}) <= ${sql.raw(String(INBOX_FILTERED_SUBJECT_MAX))}))`,
    ),
    check('inbound_messages_sender_check', sql`${t.senderContactId} is null or ${t.senderKnown}`),
    tenantPolicy(),
  ],
);

export const inboundAttachments = pgTable(
  'inbound_attachments',
  {
    id: id(),
    workspaceId: workspaceId(),
    messageId: uuid('message_id')
      .notNull()
      .references(() => inboundMessages.id),
    /** Order in the mail, from 1. */
    position: integer('position').notNull(),
    /** As sent, shortened, without control characters – shown as text only. */
    fileName: text('file_name').notNull(),
    /** The type the mail declared – information only; the kernel decides from the content. */
    declaredType: text('declared_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    state: text('state', { enum: INBOX_ITEM_STATES }).notNull(),
    skipReason: text('skip_reason', { enum: INBOX_SKIP_REASONS }),
    fileId: uuid('file_id').references(() => files.id),
    /** The receipt draft made from it. No foreign key: a discarded draft is removed. */
    receiptId: uuid('receipt_id'),
    eInvoiceSyntax: text('e_invoice_syntax', { enum: E_INVOICE_SYNTAXES }),
    eInvoiceEmbedded: boolean('e_invoice_embedded'),
    findings: text('findings')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Whether the AI reads it on its own (`INBOX_AI_READINGS`); `null`: not in use / no candidate. */
    aiReading: text('ai_reading', { enum: INBOX_AI_READINGS }),
    /** The IBAN an e-invoice names (normalised); written once with the e-invoice result. */
    payeeIban: text('payee_iban'),
    /** The IBAN differs from what the contact is known for – written once with the result. */
    bankWarning: boolean('bank_warning').notNull().default(false),
    /** Somebody confirmed the bank details were checked by a second way. */
    bankConfirmedAt: instant('bank_confirmed_at'),
    bankConfirmedBy: uuid('bank_confirmed_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('inbound_attachments_position_unique').on(t.workspaceId, t.messageId, t.position),
    index('inbound_attachments_workspace_state_idx').on(t.workspaceId, t.state, t.createdAt),
    index('inbound_attachments_workspace_receipt_idx').on(t.workspaceId, t.receiptId),
    check('inbound_attachments_position_check', sql`${t.position} >= 1`),
    check('inbound_attachments_size_check', sql`${t.sizeBytes} >= 0`),
    check(
      'inbound_attachments_text_check',
      sql`char_length(${t.fileName}) between 1 and ${sql.raw(String(INBOX_FILE_NAME_MAX))}
        and ${t.fileName} !~ '[[:cntrl:]]'
        and char_length(${t.declaredType}) between 1 and 100
        and ${t.declaredType} !~ '[[:cntrl:][:space:]]'`,
    ),
    check('inbound_attachments_state_check', sql`${t.state} in (${list(INBOX_ITEM_STATES)})`),
    // Taken: a stored file and no reason. Skipped: a reason and no file (also once discarded).
    check(
      'inbound_attachments_taken_check',
      sql`(${t.skipReason} is null and ${t.fileId} is not null and ${t.state} <> 'skipped')
        or (${t.skipReason} is not null and ${t.fileId} is null
            and ${t.skipReason} in (${list(INBOX_SKIP_REASONS)})
            and ${t.state} in ('skipped', 'discarded'))`,
    ),
    // A receipt exactly while there is a draft or a finalized receipt.
    check(
      'inbound_attachments_receipt_check',
      sql`(${t.receiptId} is not null and ${t.state} in ('draft', 'finalized'))
        or (${t.receiptId} is null and ${t.state} not in ('draft', 'finalized'))`,
    ),
    check(
      'inbound_attachments_e_invoice_check',
      sql`(${t.eInvoiceSyntax} is null and ${t.eInvoiceEmbedded} is null)
        or (${t.eInvoiceSyntax} is not null and ${t.eInvoiceEmbedded} is not null
            and ${t.eInvoiceSyntax} in (${list(E_INVOICE_SYNTAXES)}))`,
    ),
    check(
      'inbound_attachments_ai_reading_check',
      sql`${t.aiReading} is null or ${t.aiReading} in (${list(INBOX_AI_READINGS)})`,
    ),
    check(
      'inbound_attachments_bank_check',
      sql`(${t.payeeIban} is null or ${t.payeeIban} ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$')
        and (not ${t.bankWarning} or ${t.payeeIban} is not null)
        and ((${t.bankConfirmedAt} is null and ${t.bankConfirmedBy} is null)
             or (${t.bankConfirmedAt} is not null and ${t.bankWarning}))`,
    ),
    check(
      'inbound_attachments_findings_check',
      sql`array_position(${t.findings}, null) is null
        and ${t.findings} <@ array[${list(E_INVOICE_READ_FINDINGS)}]::text[]`,
    ),
    tenantPolicy(),
  ],
);
