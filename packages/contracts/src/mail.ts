import { z } from 'zod';
import { idSchema, instantSchema, textSchema } from './common.ts';

// Mail of a workspace (MAIL-01 … MAIL-06, SET-09): the own mailbox – SMTP to
// send, optionally IMAP to file a copy in "Gesendet" – and the documents sent from it.
// Passwords go in once and never come back: an answer says only whether one is stored
// (docs/security.md §5). A message that was sent or gave up is a business letter and stays
// as it is (R-GOBD-04); "send again" creates a new message.

// ── mailbox ────────────────────────────────────────────────────────────────────────────────

/**
 * How the connection is protected: `tls` – implicit TLS (465, 993); `starttls` – plain
 * greeting, then STARTTLS is required (587); `none` – no encryption, only towards a mail catcher
 * on a private address of a development or test instance (`MAIL_ALLOW_PRIVATE_HOSTS`).
 */
export const MAIL_SECURITY_MODES = ['tls', 'starttls', 'none'] as const;
export const mailSecuritySchema = z.enum(MAIL_SECURITY_MODES);
export type MailSecurity = z.infer<typeof mailSecuritySchema>;

/** Ports a mail server may use without a further switch (`MAIL_EXTRA_PORTS` adds more). */
export const MAIL_DEFAULT_PORTS = [465, 587, 993] as const;

/** At most this many addresses in To, Cc and Bcc together. */
export const MAX_MAIL_RECIPIENTS = 10;

const HOST_LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/**
 * A host name or an IP literal, lower case, without port. `[::1]` is accepted and stored without
 * the brackets. Whether the host may be reached at all is decided by the server when it saves
 * and connects (private ranges are refused, docs/security.md §6).
 */
export const mailHostSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(253)
  .transform((value) => (value.startsWith('[') && value.endsWith(']') ? value.slice(1, -1) : value))
  .refine(
    (value) =>
      z.ipv4().safeParse(value).success ||
      z.ipv6().safeParse(value).success ||
      value.split('.').every((label) => HOST_LABEL.test(label)),
    { message: 'Expected a host name or an IP address' },
  );

export const mailPortSchema = z.number().int().min(1).max(65535);

/**
 * One address, without a display name. Control characters and line breaks are refused, so an
 * address can never smuggle a header (docs/security.md §6).
 */
export const mailAddressSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

/** A name in a header (`From`): one line, no control characters. */
export const mailDisplayNameSchema = textSchema(120).refine(
  (value) => !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value),
  { message: 'One line without control characters' },
);

const usernameSchema = z
  .string()
  .trim()
  .min(1)
  .max(254)
  .refine((value) => !/[\p{Cc}]/u.test(value), { message: 'No control characters' });

/** A password as typed; it is sealed at once and never returned. */
const passwordSchema = z
  .string()
  .min(1)
  .max(500)
  .refine((value) => !/[\r\n\0]/.test(value), { message: 'No line breaks' });

const folderSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((value) => !/[\p{Cc}]/u.test(value), { message: 'No control characters' });

/** `GET /delivery/account` – the mailbox; passwords only as "stored: yes/no". */
export const mailAccountSchema = z.object({
  id: idSchema,
  fromName: z.string(),
  fromEmail: z.string(),
  smtp: z.object({
    host: z.string(),
    port: mailPortSchema,
    security: mailSecuritySchema,
    username: z.string(),
  }),
  hasSmtpSecret: z.boolean(),
  /** `null`: sent mail is not filed (IMAP is optional). */
  imap: z
    .object({
      host: z.string(),
      port: mailPortSchema,
      security: mailSecuritySchema,
      username: z.string(),
      /** The folder a copy of every sent mail is appended to, e.g. `Sent` or `Gesendet`. */
      sentFolder: z.string(),
    })
    .nullable(),
  hasImapSecret: z.boolean(),
  /** MAIL-06: a copy of every mail to the own address (prefilled as Bcc). */
  bccSelf: z.boolean(),
  /** The last connection test succeeded at this instant; `null` after a change or a failure. */
  verifiedAt: instantSchema.nullable(),
  updatedAt: instantSchema,
});
export type MailAccount = z.infer<typeof mailAccountSchema>;

/** `GET /delivery/account` – `null` while no mailbox is set up. */
export const mailAccountResponseSchema = z.object({ account: mailAccountSchema.nullable() });

/**
 * `PUT /delivery/account` – creates or replaces the mailbox. A password `null` keeps the stored
 * one; without a stored one it is required (`VALIDATION_FAILED` at `smtp.password` /
 * `imap.password`). Saving clears `verifiedAt`: the next send needs a successful test.
 */
export const saveMailAccountRequestSchema = z.object({
  fromName: mailDisplayNameSchema,
  fromEmail: mailAddressSchema,
  smtp: z.object({
    host: mailHostSchema,
    port: mailPortSchema,
    security: mailSecuritySchema,
    username: usernameSchema,
    password: passwordSchema.nullable(),
  }),
  imap: z
    .object({
      host: mailHostSchema,
      port: mailPortSchema,
      security: mailSecuritySchema,
      username: usernameSchema,
      password: passwordSchema.nullable(),
      sentFolder: folderSchema,
    })
    .nullable(),
  bccSelf: z.boolean(),
});
export type SaveMailAccountRequest = z.infer<typeof saveMailAccountRequestSchema>;

/**
 * Why a connection or a delivery did not work – the interface turns it into a German sentence.
 * Never contains credentials.
 */
export const MAIL_FAILURE_KINDS = [
  /** The host name does not resolve. */
  'host_not_found',
  /** The host resolves to a private, loopback, link-local or otherwise internal address. */
  'host_not_allowed',
  /** The port is not one of `MAIL_DEFAULT_PORTS` (or `MAIL_EXTRA_PORTS`). */
  'port_not_allowed',
  /** No encryption towards a public server, or STARTTLS was not offered. */
  'insecure_connection',
  /** The server did not answer in time. */
  'timeout',
  /** The connection was refused or broke off. */
  'connection_failed',
  /** TLS handshake or certificate check failed. */
  'tls_failed',
  /** User name or password were refused. */
  'auth_failed',
  /** The server refused one or more recipients. */
  'recipient_rejected',
  /** The server refused the message (size, policy, sender …). */
  'message_rejected',
  /** The IMAP folder for sent mail does not exist or cannot be written. */
  'folder_failed',
  /** A stored password could not be opened (master key changed?) – enter it again. */
  'secret_unreadable',
  /** The stored document no longer matches its hash. */
  'attachment_changed',
  /** The mailbox was removed or the document is gone. */
  'not_available',
  'unknown',
] as const;
export const mailFailureKindSchema = z.enum(MAIL_FAILURE_KINDS);
export type MailFailureKind = z.infer<typeof mailFailureKindSchema>;

export const mailFailureSchema = z.object({
  kind: mailFailureKindSchema,
  /**
   * What the server answered, shortened (≤ 300 characters) and cleaned of user name, password
   * and control characters; `null` when there was no answer.
   */
  detail: z.string().max(300).nullable(),
});
export type MailFailure = z.infer<typeof mailFailureSchema>;

export const mailConnectionResultSchema = z.object({
  ok: z.boolean(),
  failure: mailFailureSchema.nullable(),
});

/** `POST /delivery/account/test` – tests the saved mailbox; success sets `verifiedAt`. */
export const mailAccountTestResponseSchema = z.object({
  ok: z.boolean(),
  smtp: mailConnectionResultSchema,
  /** `null` without IMAP. */
  imap: mailConnectionResultSchema.nullable(),
  account: mailAccountSchema,
});
export type MailAccountTestResponse = z.infer<typeof mailAccountTestResponseSchema>;

/**
 * `details` of `MAIL_HOST_REJECTED` (422): which server of the request cannot be used and why.
 * `reason` is one of `host_not_found`, `host_not_allowed`, `port_not_allowed`,
 * `insecure_connection`.
 */
export const mailHostRejectedErrorDetailsSchema = z.object({
  server: z.enum(['smtp', 'imap']),
  reason: mailFailureKindSchema,
});
export type MailHostRejectedErrorDetails = z.infer<typeof mailHostRejectedErrorDetailsSchema>;

// ── messages ───────────────────────────────────────────────────────────────────────────────

/**
 * What can be sent. Corrections are invoices of `kind: 'correction'` and go the same way; offers
 * are finalized offers with their stored PDF, `dunning_notice` a reminder or
 * dunning letter (7.4) with its stored PDF.
 */
export const MAIL_ENTITY_TYPES = ['invoice', 'offer', 'dunning_notice'] as const;
export const mailEntityTypeSchema = z.enum(MAIL_ENTITY_TYPES);
export type MailEntityType = z.infer<typeof mailEntityTypeSchema>;

export const mailEntitySchema = z.object({ type: mailEntityTypeSchema, id: idSchema });
export type MailEntity = z.infer<typeof mailEntitySchema>;

/** `queued` – waiting or between attempts; `sent` and `failed` are final (🔒). */
export const MAIL_MESSAGE_STATUSES = ['queued', 'sent', 'failed'] as const;
export const mailMessageStatusSchema = z.enum(MAIL_MESSAGE_STATUSES);
export type MailMessageStatus = z.infer<typeof mailMessageStatusSchema>;

/** Attempts of one message: the first and at most five repetitions. */
export const MAX_MAIL_ATTEMPTS = 6;

/** What became of the copy in the sent folder: filed, could not be filed, no IMAP. */
export const MAIL_ARCHIVE_STATES = ['stored', 'failed', 'skipped'] as const;
export const mailArchiveStateSchema = z.enum(MAIL_ARCHIVE_STATES);
export type MailArchiveState = z.infer<typeof mailArchiveStateSchema>;

export const mailMessageSchema = z.object({
  id: idSchema,
  entity: mailEntitySchema,
  status: mailMessageStatusSchema,
  fromName: z.string(),
  fromEmail: z.string(),
  to: z.array(z.string()),
  cc: z.array(z.string()),
  bcc: z.array(z.string()),
  subject: z.string(),
  /** Plain text, exactly as sent. */
  body: z.string(),
  attachment: z.object({
    fileId: idSchema,
    name: z.string(),
    sizeBytes: z.number().int().min(0),
    /** SHA-256 of the attached bytes – the same as the stored document (R-RE-05). */
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
  }),
  attempts: z.number().int().min(0),
  /** When the next attempt is due; only while `queued` after a failed attempt. */
  nextAttemptAt: instantSchema.nullable(),
  /** The reason of the last failed attempt; on `failed` the reason it gave up. */
  failure: mailFailureSchema.nullable(),
  sentAt: instantSchema.nullable(),
  failedAt: instantSchema.nullable(),
  archive: mailArchiveStateSchema.nullable(),
  /** The `Message-ID` header, e.g. `<0190…@billjack.example>`. */
  messageId: z.string(),
  /** The message this one sends again. */
  resendOfId: idSchema.nullable(),
  createdByName: z.string().nullable(),
  createdAt: instantSchema,
});
export type MailMessage = z.infer<typeof mailMessageSchema>;

const recipientsSchema = z.array(mailAddressSchema).max(MAX_MAIL_RECIPIENTS);

/**
 * The subject as one header line: line breaks and control characters become spaces
 * (header injection is neutralized, not passed on – docs/security.md §6).
 */
export const mailSubjectSchema = textSchema(200).transform((value) =>
  value
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim(),
);

/**
 * `POST /delivery/messages` – queues a document for sending (R-RE-10: only after the dialog).
 * Subject: one line; body: plain text. Every address once over To, Cc and Bcc, at most
 * `MAX_MAIL_RECIPIENTS` together.
 */
export const sendDocumentRequestSchema = z
  .object({
    entity: mailEntitySchema,
    to: recipientsSchema.min(1),
    cc: recipientsSchema.default([]),
    bcc: recipientsSchema.default([]),
    subject: mailSubjectSchema,
    body: z.string().max(20_000),
  })
  .superRefine((value, ctx) => {
    const all = [...value.to, ...value.cc, ...value.bcc];
    if (all.length > MAX_MAIL_RECIPIENTS) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: `At most ${String(MAX_MAIL_RECIPIENTS)} recipients`,
      });
    }
    if (new Set(all).size !== all.length) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: 'Every address only once' });
    }
  });
export type SendDocumentRequest = z.input<typeof sendDocumentRequestSchema>;

/** `GET /delivery/messages?entityType=&entityId=` – the delivery log of a document (MAIL-04). */
export const mailMessageListQuerySchema = z.object({
  entityType: mailEntityTypeSchema,
  entityId: idSchema,
});
export const mailMessageListResponseSchema = z.object({ items: z.array(mailMessageSchema) });

/** `GET /delivery/compose?entityType=&entityId=` – what the send dialog starts with (MAIL-02). */
export const mailComposeQuerySchema = mailMessageListQuerySchema;

/** Why the document cannot be sent right now. */
export const MAIL_COMPOSE_BLOCKERS = [
  'no_account',
  'account_not_verified',
  'not_finalized',
] as const;
export const mailComposeBlockerSchema = z.enum(MAIL_COMPOSE_BLOCKERS);
export type MailComposeBlocker = z.infer<typeof mailComposeBlockerSchema>;

export const mailComposeSchema = z.object({
  entity: mailEntitySchema,
  /** Empty: the dialog can send. */
  blockers: z.array(mailComposeBlockerSchema),
  from: z.object({ name: z.string(), email: z.string() }).nullable(),
  /** The billing e-mail of the contact, if there is one. */
  to: z.array(z.string()),
  cc: z.array(z.string()),
  /** The own address when `bccSelf` is on (MAIL-06). */
  bcc: z.array(z.string()),
  /** From the default mail template of the document kind, placeholders resolved (MAIL-03). */
  subject: z.string(),
  body: z.string(),
  /** Placeholders without a value (left empty) – the dialog points them out. */
  missingPlaceholders: z.array(z.string()),
  /** The stored PDF that will be attached; `null` while the document has none. */
  attachment: z.object({ name: z.string(), sizeBytes: z.number().int().min(0) }).nullable(),
});
export type MailCompose = z.infer<typeof mailComposeSchema>;

// `POST /delivery/messages/:id/resend` takes no body: a new message with the same recipients,
// subject and text and the stored document; the old one stays.

export const MAIL_ERROR_CODES = [
  /** 409 – there is no mailbox yet. */
  'MAIL_ACCOUNT_MISSING',
  /** 409 – the mailbox was changed or its last test failed: test it first. */
  'MAIL_ACCOUNT_NOT_VERIFIED',
  /** 422 – a server of the mailbox cannot be used; `details`: `MailHostRejectedErrorDetails`. */
  'MAIL_HOST_REJECTED',
  /** 409 – only finalized documents (with their stored PDF) can be sent. */
  'MAIL_DOCUMENT_NOT_FINALIZED',
  /** 409 – the message is still being sent; it can be sent again once it is sent or failed. */
  'MAIL_MESSAGE_PENDING',
  /**
   * 422 – a request with an API token named an address that is not the contact's stored
   * recipient (or the mailbox itself). In the app the dialog confirms every address instead.
   */
  'MAIL_RECIPIENT_NOT_ON_RECORD',
] as const;
export type MailErrorCode = (typeof MAIL_ERROR_CODES)[number];
