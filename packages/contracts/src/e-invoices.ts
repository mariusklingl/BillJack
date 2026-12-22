// E-invoice of a finalized invoice (INV-20): XRechnung 3.0 as UN/CEFACT CII,
// written once from the frozen invoice on request, stored as a file with its hash and never
// calculated again. Checked by BillJack's own tests – not by the official validator (KoSIT).
import { z } from 'zod';
import { idSchema, instantSchema } from './common.ts';
import { fileRefSchema } from './kernel/files.ts';

export const E_INVOICE_FORMATS = ['xrechnung_cii'] as const;
export const eInvoiceFormatSchema = z.enum(E_INVOICE_FORMATS);
export type EInvoiceFormat = z.infer<typeof eInvoiceFormatSchema>;

/** The version of XRechnung BillJack writes. */
export const XRECHNUNG_VERSION = '3.0';

/** What XRechnung requires and the invoice or the company data lack (BillJack's field names). */
export const E_INVOICE_MISSING_FIELDS = [
  'invoice_number',
  'invoice_date',
  'service_date',
  'issuer_email',
  'issuer_phone',
  'issuer_postcode',
  'issuer_city',
  'issuer_tax_id',
  'recipient_name',
  'recipient_country',
  'recipient_postcode',
  'recipient_city',
  'recipient_email',
] as const;
export const eInvoiceMissingFieldSchema = z.enum(E_INVOICE_MISSING_FIELDS);
export type EInvoiceMissingField = z.infer<typeof eInvoiceMissingFieldSchema>;

/** Why no XRechnung is written for this document at all. */
export const E_INVOICE_UNSUPPORTED_REASONS = [
  'not_finalized',
  'not_an_invoice',
  'currency',
  'mixed_tax_with_total_discount',
  'sums_inconsistent',
] as const;
export const eInvoiceUnsupportedReasonSchema = z.enum(E_INVOICE_UNSUPPORTED_REASONS);
export type EInvoiceUnsupportedReason = z.infer<typeof eInvoiceUnsupportedReasonSchema>;

export const eInvoiceSchema = z.object({
  id: idSchema,
  invoiceId: idSchema,
  format: eInvoiceFormatSchema,
  formatVersion: z.string(),
  file: fileRefSchema,
  /** Always `false` until an official validator is connected (the screen says so). */
  officiallyValidated: z.literal(false),
  createdAt: instantSchema,
});
export type EInvoice = z.infer<typeof eInvoiceSchema>;

/**
 * `GET /invoices/:id/e-invoice` – the stored e-invoice, or what would stop writing one now.
 * Reading never writes.
 */
export const eInvoiceStateSchema = z.object({
  eInvoice: eInvoiceSchema.nullable(),
  missing: z.array(eInvoiceMissingFieldSchema),
  unsupported: eInvoiceUnsupportedReasonSchema.nullable(),
});
export type EInvoiceState = z.infer<typeof eInvoiceStateSchema>;

// ── errors (`details` of `POST /invoices/:id/e-invoice`) ─────────────────────────────────────

/** 422 `E_INVOICE_INCOMPLETE`: fill these in the company data or the contact. */
export const eInvoiceIncompleteErrorDetailsSchema = z.object({
  missing: z.array(eInvoiceMissingFieldSchema).min(1),
});
/** 409 `E_INVOICE_UNSUPPORTED`. */
export const eInvoiceUnsupportedErrorDetailsSchema = z.object({
  reason: eInvoiceUnsupportedReasonSchema,
});

export const E_INVOICE_ERROR_CODES = {
  E_INVOICE_INCOMPLETE: 422,
  E_INVOICE_UNSUPPORTED: 409,
} as const;
