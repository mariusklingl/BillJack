import { z } from 'zod';
import { instantSchema } from '../common.ts';

// Letterhead (SET-06; screen SCR-73). Reading needs `read`, changing `manage`.
// Finalized documents keep the look they were created with (the PDF is stored).

export const LOGO_POSITIONS = ['left', 'center', 'right'] as const;
export const DOCUMENT_FONTS = ['source_sans_3'] as const;

const layoutFields = {
  logoPosition: z.enum(LOGO_POSITIONS),
  /** `#rrggbb`, lower case. Used for name, logo and rules in the letterhead. */
  accentColor: z.string().regex(/^#[0-9a-f]{6}$/),
  font: z.enum(DOCUMENT_FONTS),
  footerCompany: z.boolean(),
  footerContact: z.boolean(),
  footerBank: z.boolean(),
  /** The small sender line above the address (window envelope). */
  returnAddressLine: z.boolean(),
  /** Fold and punch marks after DIN 5008. */
  foldMarks: z.boolean(),
};

/**
 * R-PAY-01: print a GiroCode (EPC QR code) on invoices. The default of every new invoice draft;
 * each draft keeps its own switch. Not part of `DocumentLayout`: whether a document carries a
 * code is decided per document.
 */
const paymentCodeField = z.boolean();

/** `GET /settings/layout` */
export const layoutSettingsSchema = z.object({
  ...layoutFields,
  paymentCode: paymentCodeField,
  updatedAt: instantSchema.nullable(),
});
export type LayoutSettings = z.infer<typeof layoutSettingsSchema>;

/** `PUT /settings/layout` – without `paymentCode` the stored switch stays as it is. */
export const updateLayoutSettingsRequestSchema = z.object({
  ...layoutFields,
  paymentCode: paymentCodeField.optional(),
});

/** What a workspace starts with. */
export const DEFAULT_LAYOUT_SETTINGS = {
  logoPosition: 'left',
  accentColor: '#1f4a5c',
  font: 'source_sans_3',
  footerCompany: true,
  footerContact: true,
  footerBank: true,
  returnAddressLine: true,
  foldMarks: false,
  paymentCode: true,
} as const satisfies z.infer<typeof updateLayoutSettingsRequestSchema>;
