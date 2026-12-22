import { z } from 'zod';
import { centsSchema, countryCodeSchema, dateSchema } from './common.ts';
import { DOCUMENT_FONTS, LOGO_POSITIONS } from './settings/layout.ts';
import { issuerSnapshotSchema } from './settings/company.ts';
import { TAX_REGIMES } from './settings/tax-status.ts';

// What a printed document shows (invoice, correction): the one input of the live preview in the
// editor and of the PDF renderer (`packages/pdf`). It is built by `packages/domain/src/invoice`
// from an invoice, the sender and the tax status – texts with placeholders already resolved,
// amounts already calculated. A renderer only lays out; it never calculates (R-GELD-03).

export const DOCUMENT_KINDS = ['invoice', 'correction'] as const;
export const documentKindSchema = z.enum(DOCUMENT_KINDS);
export type DocumentKind = z.infer<typeof documentKindSchema>;

/** Storno (all items reversed) or partial correction (R-KOR-03, R-KOR-04). */
export const CORRECTION_KINDS = ['cancellation', 'partial'] as const;
export const correctionKindSchema = z.enum(CORRECTION_KINDS);
export type CorrectionKind = z.infer<typeof correctionKindSchema>;

/** Where the service is taxable (R-KU-10, INV-24). */
export const PLACES_OF_SUPPLY = ['DE', 'EU_B2B', 'NON_EU_B2B'] as const;
export const placeOfSupplySchema = z.enum(PLACES_OF_SUPPLY);
export type PlaceOfSupply = z.infer<typeof placeOfSupplySchema>;

/**
 * R-KU-10: the notice a document carries when the service is not taxable in Germany
 * (§ 3a UStG). `DE` needs none.
 */
export const PLACE_OF_SUPPLY_NOTICES = {
  EU_B2B: 'Nicht im Inland steuerbare Leistung. Steuerschuldnerschaft des Leistungsempfängers.',
  NON_EU_B2B: 'Nicht im Inland steuerbare Leistung.',
} as const satisfies Record<Exclude<PlaceOfSupply, 'DE'>, string>;

/**
 * Tax code of a line item. `KU19` = small business, no tax (R-KU-01). The others are reserved
 * for standard taxation and are not offered yet.
 */
export const TAX_CODES = ['KU19', 'S19', 'S7', 'Z0', 'RC'] as const;
export const taxCodeSchema = z.enum(TAX_CODES);
export type TaxCode = z.infer<typeof taxCodeSchema>;

/**
 * A quantity in thousandths (`1500` = 1,5): an integer like money, so nothing is ever rounded
 * on the way (`QuantityMilli` in `packages/domain`). The database stores `numeric(12,3)`.
 */
export const quantityMilliSchema = z.number().int().min(-999_999_999_999).max(999_999_999_999);

/** A discount on a line item or on the total: a share in basis points (750 = 7,5 %) or an amount. */
export const discountSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('percent'), basisPoints: z.number().int().min(1).max(10_000) }),
  z.object({ type: z.literal('amount'), cents: centsSchema.min(1).max(99_999_999_99) }),
]);
export type Discount = z.infer<typeof discountSchema>;

/** The recipient as the document prints it. In a draft every part may still be missing. */
export const documentRecipientSchema = z.object({
  /** First line of the address block: the organization, or the person. */
  name: z.string().max(200),
  /** The person when the document goes to an organization. */
  contactPerson: z.string().max(200).nullable(),
  /** Street, addition, "zip city" – at most five lines. */
  addressLines: z.array(z.string().max(200)).max(5),
  country: countryCodeSchema.nullable(),
  /** Printed when the place of supply is `EU_B2B` (R-RE-02). */
  vatId: z.string().max(20).nullable(),
  /** The customer number of the contact (info block). */
  number: z.string().max(40).nullable(),
});
export type DocumentRecipient = z.infer<typeof documentRecipientSchema>;

/**
 * The sender as the document prints it: the snapshot of the settings without the reference to
 * the tax status (the document carries `taxMode` itself). In the preview of a draft, parts the
 * company profile still lacks are empty texts.
 */
export const documentIssuerSchema = issuerSnapshotSchema.omit({ taxStatus: true });
export type DocumentIssuer = z.infer<typeof documentIssuerSchema>;

export const documentItemSchema = z.object({
  /** 1, 2, 3 … */
  position: z.number().int().min(1),
  name: z.string(),
  description: z.string().nullable(),
  quantityMilli: quantityMilliSchema,
  unit: z.string().nullable(),
  unitPriceCents: centsSchema,
  discount: discountSchema.nullable(),
  /** What the discount takes off this item, in cents (0 without discount). */
  discountCents: centsSchema,
  taxCode: taxCodeSchema,
  /** Tax rate in basis points (1900 = 19 %); 0 for `KU19`. */
  taxRateBp: z.number().int().min(0).max(10_000),
  netCents: centsSchema,
  taxCents: centsSchema,
  grossCents: centsSchema,
});
export type DocumentItem = z.infer<typeof documentItemSchema>;

export const documentSnapshotSchema = z.object({
  kind: documentKindSchema,
  /** `null`: a draft – the sheet says so instead of printing a number. */
  number: z.string().nullable(),
  /** Only on a correction: what it corrects (R-KOR-01). */
  correction: z
    .object({
      kind: correctionKindSchema,
      invoiceNumber: z.string(),
      invoiceDate: dateSchema,
      reason: z.string().nullable(),
    })
    .nullable(),
  issuer: documentIssuerSchema,
  recipient: documentRecipientSchema,
  /** `null` only in a draft. */
  invoiceDate: dateSchema.nullable(),
  /** One day or a period; `null` only in a draft. */
  service: z
    .union([z.object({ date: dateSchema }), z.object({ start: dateSchema, end: dateSchema })])
    .nullable(),
  dueDate: dateSchema.nullable(),
  paymentTermDays: z.number().int().min(0).nullable(),
  /** Order number of the customer (info block). */
  reference: z.string().nullable(),
  subject: z.string(),
  /** Placeholders resolved; line breaks are kept. */
  headerText: z.string(),
  footerText: z.string(),
  items: z.array(documentItemSchema),
  /** Sum of the items before the total discount. */
  subtotalCents: centsSchema,
  totalDiscount: discountSchema.nullable(),
  totalDiscountCents: centsSchema,
  netCents: centsSchema,
  taxCents: centsSchema,
  grossCents: centsSchema,
  currency: z.literal('EUR'),
  /** The tax regime on the service date (R-KU-03); `null` only in a draft without a tax status. */
  taxMode: z.enum(TAX_REGIMES).nullable(),
  placeOfSupply: placeOfSupplySchema,
  /**
   * Sentences printed under the total, in this order: the notice of R-KU-02 in the small-business
   * regime, the notice of R-KU-10 when the service is not taxable in Germany.
   */
  notices: z.array(z.string()),
});
export type DocumentSnapshot = z.infer<typeof documentSnapshotSchema>;

/** The look of a document: the letterhead settings without their timestamp (SET-06). */
export const documentLayoutSchema = z.object({
  logoPosition: z.enum(LOGO_POSITIONS),
  accentColor: z.string().regex(/^#[0-9a-f]{6}$/),
  font: z.enum(DOCUMENT_FONTS),
  footerCompany: z.boolean(),
  footerContact: z.boolean(),
  footerBank: z.boolean(),
  returnAddressLine: z.boolean(),
  foldMarks: z.boolean(),
});
export type DocumentLayout = z.infer<typeof documentLayoutSchema>;
