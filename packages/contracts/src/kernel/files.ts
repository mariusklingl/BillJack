import { z } from 'zod';
import { idSchema, instantSchema } from '../common.ts';

/**
 * Media types BillJack stores (docs/security.md §6). Detected from the content, never
 * from name or header. XML only for e-invoices, CSV only for bank imports – the calling
 * service narrows the list.
 */
export const ALLOWED_UPLOAD_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'text/csv',
  'application/xml',
  // Only what BillJack builds itself (the full export) – never an upload; callers must name it.
  'application/zip',
] as const;

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/** How a stored file appears in every response. The storage key never leaves the server. */
export const fileRefSchema = z.object({
  id: idSchema,
  name: z.string(),
  mime: z.string(),
  sizeBytes: z.number().int().min(0),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  createdAt: instantSchema,
});
export type FileRef = z.infer<typeof fileRefSchema>;
