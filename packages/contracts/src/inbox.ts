import { z } from 'zod';
import { idSchema, instantSchema, pageOf, pageQuerySchema } from './common.ts';
import { mailFailureSchema } from './mail.ts';

// The mailbox inbox (MAIL-08, RCP-13, RCP-15): BillJack reads the IMAP folders
// of the workspace's mailbox (the one of `delivery`) – only reading: it never
// deletes, moves or flags a mail and opens every folder read-only. Attachments of the allowed
// types become receipt drafts; e-invoices (XRechnung/ZUGFeRD as CII, UBL) fill the draft. Of a
// mail BillJack keeps only the sender address, a shortened subject and the date – never the text.
// Everything in a mail is data: file names are shown as text, nothing is followed or rendered.

// ── limits ─────────────────────────────────────────────────────────────────────────────────

/** At most this many attachments of one mail are taken; the rest is listed as skipped. */
export const INBOX_MAX_ATTACHMENTS_PER_MAIL = 10;
/** At most this many new mails per folder and run; the next run continues. */
export const INBOX_MAX_MAILS_PER_RUN = 25;
/** Bytes downloaded per run at most (all folders together); the next run continues. */
export const INBOX_MAX_BYTES_PER_RUN = 100 * 1024 * 1024;
/** Folders read per mailbox. */
export const INBOX_MAX_FOLDERS = 5;
/**
 * At most this many new entries (attachments) per sender address and run – protection against a
 * flood. The first mail of a sender in a run is always taken (it has at most
 * `INBOX_MAX_ATTACHMENTS_PER_MAIL` attachments); a further mail over the limit stays in the
 * mailbox and is read by a later run.
 */
export const INBOX_MAX_ITEMS_PER_SENDER_PER_RUN = 10;
/** Of a mail the sender filter held back, the subject is kept shortened to this many characters. */
export const INBOX_FILTERED_SUBJECT_MAX = 60;
/** How many held-back mails the settings list. */
export const INBOX_FILTERED_LIST_MAX = 20;
/** A subject is kept shortened to this many characters. */
export const INBOX_SUBJECT_MAX = 200;
/** A file name is kept shortened to this many characters. */
export const INBOX_FILE_NAME_MAX = 200;

/** How often the mailbox is read, in minutes (the job checks every 5 minutes). */
export const INBOX_INTERVALS = [5, 15, 30, 60, 240] as const;
export const inboxIntervalSchema = z.literal(INBOX_INTERVALS);
export type InboxInterval = (typeof INBOX_INTERVALS)[number];
export const INBOX_DEFAULT_INTERVAL: InboxInterval = 15;

// ── settings ───────────────────────────────────────────────────────────────────────────────

/**
 * Which mails become entries: `all` – every sender (default: the invoice of a new supplier must
 * not get lost); `known_contacts` – only mails whose sender address is stored at a contact (the
 * whole address, case does not matter). The address is a filter against floods, no proof of
 * origin: it can be forged. Held-back mails are counted and listed, nothing is changed in the
 * mailbox.
 */
export const INBOX_SENDER_FILTERS = ['all', 'known_contacts'] as const;
export const inboxSenderFilterSchema = z.enum(INBOX_SENDER_FILTERS);
export type InboxSenderFilter = z.infer<typeof inboxSenderFilterSchema>;
export const INBOX_DEFAULT_SENDER_FILTER: InboxSenderFilter = 'all';

/** An IMAP folder name as typed (`INBOX`, `Rechnungen`, `INBOX/Belege`). */
export const inboxFolderSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((value) => !/[\p{Cc}]/u.test(value), { message: 'No control characters' });

/** `PUT /inbox/settings` – which folders are read, whether and how often. */
export const saveInboxSettingsRequestSchema = z.object({
  enabled: z.boolean(),
  folders: z
    .array(inboxFolderSchema)
    .min(1)
    .max(INBOX_MAX_FOLDERS)
    .refine((folders) => new Set(folders).size === folders.length, {
      message: 'Every folder only once',
    }),
  intervalMinutes: inboxIntervalSchema,
  /** Absent: unchanged (a new inbox starts with `all`). */
  senderFilter: inboxSenderFilterSchema.optional(),
});
export type SaveInboxSettingsRequest = z.infer<typeof saveInboxSettingsRequestSchema>;

/** What a read of the mailbox did last. */
export const inboxFetchStatusSchema = z.object({
  /** The last run that reached the server (successful or not); `null`: never. */
  lastFetchAt: instantSchema.nullable(),
  /** The last run that read every folder without a failure. */
  lastSuccessAt: instantSchema.nullable(),
  /** The failure of the last run; `null` when it succeeded. Never contains credentials. */
  lastFailure: mailFailureSchema.nullable(),
  /** A run is queued or running ("jetzt abrufen"). */
  pending: z.boolean(),
  /** Mails the sender filter held back in the last successful run (no entries made). */
  filteredLastRun: z.number().int().min(0),
  /** Mails over the limit per sender that still wait in the mailbox after the last run. */
  deferredLastRun: z.number().int().min(0),
});
export type InboxFetchStatus = z.infer<typeof inboxFetchStatusSchema>;

/** A mail the sender filter held back: only the domain of the sender and a short subject. */
export const inboxFilteredMailSchema = z.object({
  senderDomain: z.string().nullable(),
  /** Shortened to `INBOX_FILTERED_SUBJECT_MAX`. */
  subject: z.string().nullable(),
  receivedAt: instantSchema,
});
export type InboxFilteredMail = z.infer<typeof inboxFilteredMailSchema>;

export const inboxSettingsSchema = z.object({
  /** The mailbox of the workspace has IMAP access (`delivery`): without it nothing can be read. */
  imapAvailable: z.boolean(),
  /** `null` while the inbox was never set up. */
  mailbox: z
    .object({
      id: idSchema,
      enabled: z.boolean(),
      folders: z.array(z.string()),
      intervalMinutes: inboxIntervalSchema,
      senderFilter: inboxSenderFilterSchema,
      updatedAt: instantSchema,
    })
    .nullable(),
  status: inboxFetchStatusSchema,
  /** The newest mails the sender filter held back (at most `INBOX_FILTERED_LIST_MAX`). */
  filtered: z.array(inboxFilteredMailSchema),
});
export type InboxSettings = z.infer<typeof inboxSettingsSchema>;

/** `POST /inbox/fetch` – 202: a run is queued. */
export const inboxFetchResponseSchema = z.object({ status: inboxFetchStatusSchema });
export type InboxFetchResponse = z.infer<typeof inboxFetchResponseSchema>;

// ── items (one per attachment) ─────────────────────────────────────────────────────────────

/**
 * Where an attachment stands:
 * `pending` – taken, the draft is being made; `draft` – a receipt draft waits for review;
 * `failed` – the draft could not be made (it is tried again); `finalized` – the receipt was
 * finalized; `discarded` – draft or attachment was discarded; `skipped` – not taken (see reason).
 */
export const INBOX_ITEM_STATES = [
  'pending',
  'draft',
  'failed',
  'finalized',
  'discarded',
  'skipped',
] as const;
export const inboxItemStateSchema = z.enum(INBOX_ITEM_STATES);
export type InboxItemState = z.infer<typeof inboxItemStateSchema>;

/** Why an attachment was not taken. */
export const INBOX_SKIP_REASONS = [
  /** More than `INBOX_MAX_ATTACHMENTS_PER_MAIL` attachments in the mail. */
  'too_many_attachments',
  /** Larger than an upload may be. */
  'too_large',
  /** The download budget of the run was used up. */
  'run_limit',
  /** An archive (ZIP, RAR …) – never unpacked. */
  'archive',
  /** Neither PDF, picture nor XML by its declared type. */
  'type_not_supported',
  /** The content is not what it claims (decided by the kernel from the bytes). */
  'content_not_allowed',
  /** Empty, or the server delivered nothing. */
  'empty',
  /** Nested deeper than BillJack reads. */
  'too_deep',
] as const;
export const inboxSkipReasonSchema = z.enum(INBOX_SKIP_REASONS);
export type InboxSkipReason = z.infer<typeof inboxSkipReasonSchema>;

/** The syntax of an e-invoice that was read. */
export const E_INVOICE_SYNTAXES = ['cii', 'ubl'] as const;
export const eInvoiceSyntaxSchema = z.enum(E_INVOICE_SYNTAXES);
export type EInvoiceSyntax = z.infer<typeof eInvoiceSyntaxSchema>;

/**
 * What reading an e-invoice noticed (RCP-13). The draft keeps the affected fields empty; the
 * interface shows a hint for each.
 */
export const E_INVOICE_READ_FINDINGS = [
  /** The sums do not add up: no amounts were taken. */
  'sums_inconsistent',
  /** Not in EUR: no amounts were taken. */
  'foreign_currency',
  /** A credit note or corrected invoice: no amounts were taken. */
  'credit_note',
  /** VAT reverse charge on the invoice: check § 13b. */
  'reverse_charge',
  /** The XML could not be read as an e-invoice: a plain draft was made. */
  'unreadable',
] as const;
export const eInvoiceReadFindingSchema = z.enum(E_INVOICE_READ_FINDINGS);
export type EInvoiceReadFinding = z.infer<typeof eInvoiceReadFindingSchema>;

export const inboxEInvoiceSchema = z.object({
  syntax: eInvoiceSyntaxSchema,
  /** The XML was embedded in the PDF (ZUGFeRD / Factur-X). */
  embedded: z.boolean(),
});
export type InboxEInvoice = z.infer<typeof inboxEInvoiceSchema>;

/**
 * Whether the AI reads the entry on its own (only PDFs and pictures; e-invoices need no AI):
 * `queued` – it is being read; `unknown_sender` – the sender is no contact, so it is not read on
 * its own ("Mit KI lesen" by hand); `share_used` – the share of the monthly limit for the inbox
 * is used up; `limit_reached` – the monthly limit is reached. `null`: reading receipts with the AI
 * is not in use, or the entry is no candidate.
 */
export const INBOX_AI_READINGS = [
  'queued',
  'unknown_sender',
  'share_used',
  'limit_reached',
] as const;
export const inboxAiReadingSchema = z.enum(INBOX_AI_READINGS);
export type InboxAiReading = z.infer<typeof inboxAiReadingSchema>;

/**
 * An e-invoice names an IBAN that differs from the one stored at its contact, or the contact has
 * none stored while an earlier e-invoice of it named another one. The entry carries the warning
 * until somebody confirms that the account was checked by a second way – also after the receipt
 * was finalized. BillJack never stores the IBAN at the contact by itself.
 */
export const inboxBankCheckSchema = z.object({
  /** The IBAN the invoice names (normalised). */
  payeeIban: z.string(),
  confirmedAt: instantSchema.nullable(),
});
export type InboxBankCheck = z.infer<typeof inboxBankCheckSchema>;

export const inboxItemSchema = z.object({
  id: idSchema,
  state: inboxItemStateSchema,
  /** The file name as sent – text only. */
  fileName: z.string(),
  /** Bytes as the mail declared them (before decoding). */
  sizeBytes: z.number().int().min(0),
  skipReason: inboxSkipReasonSchema.nullable(),
  /** Stored original (PDF, picture or XML); `null` when skipped. */
  fileId: idSchema.nullable(),
  /** The receipt draft made from it; `null` before, or after it was discarded. */
  receiptId: idSchema.nullable(),
  eInvoice: inboxEInvoiceSchema.nullable(),
  findings: z.array(eInvoiceReadFindingSchema),
  aiReading: inboxAiReadingSchema.nullable(),
  bankCheck: inboxBankCheckSchema.nullable(),
  message: z.object({
    id: idSchema,
    /** Sender address only (no name). */
    fromAddress: z.string().nullable(),
    /** The address is stored at a contact (whole address, case does not matter). */
    knownSender: z.boolean(),
    /** Shortened to `INBOX_SUBJECT_MAX`. */
    subject: z.string().nullable(),
    /** The date the mail states; `null` when missing or unreadable. */
    sentAt: instantSchema.nullable(),
    receivedAt: instantSchema,
    folder: z.string(),
  }),
  createdAt: instantSchema,
  updatedAt: instantSchema,
});
export type InboxItem = z.infer<typeof inboxItemSchema>;

/** Tabs of the list: waiting for review (`pending`, `draft`, `failed`), skipped, done (rest). */
export const INBOX_ITEM_VIEWS = ['open', 'skipped', 'done', 'all'] as const;
export const inboxItemViewSchema = z.enum(INBOX_ITEM_VIEWS);
export type InboxItemView = z.infer<typeof inboxItemViewSchema>;

/** `GET /inbox/items` – newest first. */
export const inboxItemListQuerySchema = pageQuerySchema.extend({
  view: inboxItemViewSchema.default('open'),
});
export type InboxItemListQuery = z.infer<typeof inboxItemListQuerySchema>;

export const inboxItemPageSchema = pageOf(inboxItemSchema).extend({
  /** Items per view, for the tabs. */
  counts: z.object({
    open: z.number().int().min(0),
    skipped: z.number().int().min(0),
    done: z.number().int().min(0),
  }),
});
export type InboxItemPage = z.infer<typeof inboxItemPageSchema>;

export const inboxItemResponseSchema = z.object({ item: inboxItemSchema });

// ── errors ─────────────────────────────────────────────────────────────────────────────────

export const INBOX_ERROR_CODES = [
  /** 409 – the mailbox of the workspace has no IMAP access (set it up under "E-Mail"). */
  'INBOX_IMAP_MISSING',
  /** 409 – the inbox is switched off or not set up. */
  'INBOX_DISABLED',
  /** 409 – the item cannot be discarded in its state; `details: { state }`. */
  'INBOX_ITEM_STATE_CONFLICT',
  /** 409 – the entry carries no warning about its bank details. */
  'INBOX_NO_BANK_CHECK',
] as const;
export type InboxErrorCode = (typeof INBOX_ERROR_CODES)[number];

/** `details` of `INBOX_ITEM_STATE_CONFLICT`. */
export const inboxItemStateConflictDetailsSchema = z.object({ state: inboxItemStateSchema });
