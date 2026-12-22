import { z } from 'zod';
import { idSchema, instantSchema } from './common.ts';

// Full export and export for the tax adviser (SET-12). The full export is the
// insurance independent of BillJack: every table as CSV and JSON, every file exactly once, a
// manifest with a SHA-256 for each of them. It never contains secrets: no password hashes,
// sessions, second factors, sealed mail or AI keys, API tokens or webhook secrets.

export const EXPORT_KINDS = ['full', 'tax_year'] as const;
export const exportKindSchema = z.enum(EXPORT_KINDS);
export type ExportKind = z.infer<typeof exportKindSchema>;

export const EXPORT_STATUSES = ['queued', 'running', 'done', 'failed'] as const;
export const exportStatusSchema = z.enum(EXPORT_STATUSES);
export type ExportStatus = z.infer<typeof exportStatusSchema>;

/** Why a job failed – a code, never a text of the error (it could carry data). */
export const EXPORT_FAILURES = ['build_failed', 'too_large'] as const;
export const exportFailureSchema = z.enum(EXPORT_FAILURES);
export type ExportFailure = z.infer<typeof exportFailureSchema>;

/** How long a finished export can be fetched. */
export const EXPORT_RETENTION_DAYS = 7;
/** How long a download address works – and for how many downloads: one. */
export const EXPORT_TICKET_SECONDS = 120;

export const exportYearSchema = z.number().int().min(2000).max(2100);

export const exportJobSchema = z.object({
  id: idSchema,
  kind: exportKindSchema,
  /** The tax year of a `tax_year` export; `null` for the full export. */
  year: exportYearSchema.nullable(),
  status: exportStatusSchema,
  failure: exportFailureSchema.nullable(),
  createdAt: instantSchema,
  startedAt: instantSchema.nullable(),
  finishedAt: instantSchema.nullable(),
  /** After this instant the archive is no longer offered. */
  expiresAt: instantSchema.nullable(),
  sizeBytes: z.number().int().min(0).nullable(),
  /** SHA-256 of the archive. */
  sha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .nullable(),
  tableCount: z.number().int().min(0).nullable(),
  rowCount: z.number().int().min(0).nullable(),
  fileCount: z.number().int().min(0).nullable(),
  /** The archive was downloaded; the address works once. */
  downloadedAt: instantSchema.nullable(),
});
export type ExportJob = z.infer<typeof exportJobSchema>;

export const exportJobListResponseSchema = z.object({ items: z.array(exportJobSchema) });
export type ExportJobListResponse = z.infer<typeof exportJobListResponseSchema>;

export const createFullExportRequestSchema = z.strictObject({});
export const createTaxYearExportRequestSchema = z.strictObject({ year: exportYearSchema });
export type CreateTaxYearExportRequest = z.infer<typeof createTaxYearExportRequestSchema>;

export const exportJobPathSchema = z.object({ id: idSchema });

/** A short-lived address, bound to the signed-in session; it works once. */
export const exportDownloadTicketSchema = z.object({
  url: z.string().min(1),
  expiresAt: instantSchema,
});
export type ExportDownloadTicket = z.infer<typeof exportDownloadTicketSchema>;

export const exportTicketPathSchema = z.object({
  ticket: z
    .string()
    .min(20)
    .max(100)
    .regex(/^[A-Za-z0-9_-]+$/),
});

export const EXPORT_ERROR_CODES = [
  /** 409 – a job of this kind (and year) is queued or running already. No details. */
  'EXPORT_ALREADY_RUNNING',
  /** 409 – the archive is not there yet (queued, running) or failed; `details.status`. */
  'EXPORT_NOT_READY',
  /** 410 – the archive is past its retention; build a new one. No details. */
  'EXPORT_EXPIRED',
  /** 410 – the archive was fetched already; build a new one. No details. */
  'EXPORT_ALREADY_DOWNLOADED',
  /** 404 – the address is unknown, expired, used or belongs to another session. No details. */
  'EXPORT_TICKET_INVALID',
] as const;
export type ExportErrorCode = (typeof EXPORT_ERROR_CODES)[number];

export const exportNotReadyDetailsSchema = z.object({ status: exportStatusSchema });

// ── the manifest inside the archive ─────────────────────────────────────────────────────────

const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
const archiveEntrySchema = z.object({
  path: z.string().min(1),
  bytes: z.number().int().min(0),
  sha256: sha256Schema,
});

/** `manifest.json` of an archive: what is in it, with a SHA-256 for every entry. */
export const exportManifestSchema = z.object({
  format: z.literal('billjack-export'),
  version: z.literal(1),
  kind: exportKindSchema,
  year: exportYearSchema.nullable(),
  createdAt: instantSchema,
  /** One entry per table: its rows as CSV and as JSON. */
  tables: z.array(
    z.object({
      module: z.string(),
      name: z.string(),
      rows: z.number().int().min(0),
      csv: archiveEntrySchema,
      json: archiveEntrySchema,
    }),
  ),
  /** Every stored file exactly once, under its own ID. */
  files: z.array(archiveEntrySchema.extend({ id: idSchema, name: z.string(), mime: z.string() })),
  /** Documents BillJack renders for the archive (EÜR, register of assets …). */
  documents: z.array(archiveEntrySchema.extend({ mime: z.string() })),
  /** Modules whose documents could not be rendered (the archive is built without them). */
  skippedDocuments: z.array(z.string()),
});
export type ExportManifest = z.infer<typeof exportManifestSchema>;
