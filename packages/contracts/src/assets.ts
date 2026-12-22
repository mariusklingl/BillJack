import { z } from 'zod';
import {
  centsSchema,
  dateSchema,
  idSchema,
  instantSchema,
  nullableTextSchema,
  textSchema,
} from './common.ts';

// Fixed assets and depreciation (RCP-16, R-BEL-08, R-AFA-01 … R-AFA-03, docs/data-model.md
// §7a). An asset is made from one item of a finalized expense receipt; the receipt itself never
// changes. Its acquisition costs (gross for a small business, R-AFA-01) less the private share
// of the item are written off month by month from the month of acquisition (R-AFA-02). Each
// year's amount is a dated, immutable allocation of kind `depreciation` on the asset's category
// (allocation module); the payment of the item is not an expense of its own – the module puts it
// back in the EÜR (non-cash, `reports` module) and lets the depreciation count instead.
// A disposal records its kind, day, proceeds and the residual book value; the residual book value
// is an expense of the disposal day (R-AFA-03). The proceeds of a sale arrive as money like any
// other income (category with `euer.be.anlagenabgang`, or the payments of the sale invoice the
// disposal names); the value of a withdrawal into private property flows no money and is booked
// on `euer.be.anlagenabgang` on the disposal day. Nothing is ever booked into a locked year
// (R-ZUO-08).

// ── methods and limits ─────────────────────────────────────────────────────────────────────

/**
 * `linear` – equal parts over the useful life, by month from the month of acquisition (§ 7 Abs. 1
 * EStG, R-AFA-02). `gwg` – a low-value asset written off in full in the year of acquisition
 * (§ 6 Abs. 2 EStG). `one_year_digital` – computer hardware or software with a useful life of
 * one year, written off in full in the year of acquisition (BMF 22.02.2022). The pool (`Sammelposten`, § 6 Abs. 2a) is not built:
 * it is a choice per year that starts switched off.
 */
export const ASSET_METHODS = ['linear', 'gwg', 'one_year_digital'] as const;
export const assetMethodSchema = z.enum(ASSET_METHODS);
export type AssetMethod = z.infer<typeof assetMethodSchema>;

/** Longest useful life the input takes: 100 years. */
export const USEFUL_LIFE_MAX_MONTHS = 1200;

/**
 * Where an acquisition falls by R-BEL-08 (limits without VAT): up to 250 € a work tool
 * (`work_equipment`), over 250 € up to 800 € a low-value asset (`low_value`), over 800 € an
 * asset with depreciation (`asset`).
 */
export const ACQUISITION_CLASSES = ['work_equipment', 'low_value', 'asset'] as const;
export const acquisitionClassSchema = z.enum(ACQUISITION_CLASSES);
export type AcquisitionClass = z.infer<typeof acquisitionClassSchema>;

export const assetClassificationSchema = z.object({
  /** The amount the limits are compared with. */
  netCents: centsSchema,
  /**
   * `stated` – gross less the VAT printed on the receipt. `gross` – no VAT stated: the gross
   * amount counts. If the price contains VAT anyway, the net value is lower – the interface says
   * so instead of refusing (B9: checked is the net value, booked the gross one).
   */
  netBasis: z.enum(['stated', 'gross']),
  class: acquisitionClassSchema,
});
export type AssetClassification = z.infer<typeof assetClassificationSchema>;

// ── the asset ──────────────────────────────────────────────────────────────────────────────

/** One year of the depreciation schedule, with what is booked of it. */
export const assetScheduleYearSchema = z.object({
  taxYear: z.number().int(),
  /** Months of use in the year (by month, the month of acquisition and of disposal count). */
  months: z.number().int().min(0).max(12),
  /** Depreciation of the year by the schedule (positive). */
  plannedCents: centsSchema,
  /** Depreciation booked for the year (positive; counter-entries included). */
  bookedCents: centsSchema,
  /** `plannedCents − bookedCents`: still to be booked (or to be corrected). */
  pendingCents: centsSchema,
  /** The year is locked (R-ZUO-08): nothing is booked into it any more. */
  locked: z.boolean(),
  /** Book value at the end of the year by the schedule (before a disposal of the year). */
  bookValueEndCents: centsSchema,
});
export type AssetScheduleYear = z.infer<typeof assetScheduleYearSchema>;

/**
 * How an asset left the business (R-AFA-03). `sale` – sold (the money is allocated, or the sale
 * invoice is named); `withdrawal` – taken into private property: no money flows, the value is an
 * income of line "Veräußerung oder Entnahme von Anlagevermögen"; `scrapped` – scrapped, given
 * away or lost, without proceeds.
 */
export const ASSET_DISPOSAL_KINDS = ['sale', 'withdrawal', 'scrapped'] as const;
export const assetDisposalKindSchema = z.enum(ASSET_DISPOSAL_KINDS);
export type AssetDisposalKind = z.infer<typeof assetDisposalKindSchema>;

export const assetDisposalSchema = z.object({
  /** `null` for disposals recorded before the kind was asked. */
  kind: assetDisposalKindSchema.nullable(),
  disposedOn: dateSchema,
  /**
   * `sale`: what the asset brought in – information, the money is allocated. `withdrawal`: the
   * value on the disposal day, booked as income without money flow. `scrapped`: 0.
   */
  proceedsCents: centsSchema.min(0),
  /** `sale`: the invoice the asset was sold with; its payments go to the line of the disposal. */
  invoiceId: idSchema.nullable(),
  /** The residual book value on the disposal day – an expense of that day (R-AFA-03). */
  bookValueCents: centsSchema.min(0),
  note: z.string().nullable(),
});
export type AssetDisposal = z.infer<typeof assetDisposalSchema>;

export const assetSchema = z.object({
  id: idSchema,
  receiptId: idSchema,
  receiptItemId: idSchema,
  name: z.string(),
  acquiredOn: dateSchema,
  /** Acquisition costs: the gross amount of the receipt item (R-AFA-01). */
  costCents: centsSchema.min(1),
  /** The VAT printed on the item – information only (R-BEL-04); `null` if none was stated. */
  inputTaxCents: centsSchema.min(0).nullable(),
  /** The private share of the receipt item (R-BEL-10); it is never written off. */
  privateSharePct: z.number().int().min(0).max(100),
  privateCents: centsSchema.min(0),
  /** What is written off: `costCents − privateCents`. */
  basisCents: centsSchema.min(0),
  method: assetMethodSchema,
  /** `null` for `gwg`; 12 for `one_year_digital`. */
  usefulLifeMonths: z.number().int().min(1).max(USEFUL_LIFE_MAX_MONTHS).nullable(),
  /** The category the depreciation is booked on; its EÜR position decides the line. */
  categoryId: idSchema,
  categoryName: z.string().nullable(),
  note: z.string().nullable(),
  disposal: assetDisposalSchema.nullable(),
  /** All depreciation booked so far (positive). */
  bookedCents: centsSchema,
  /** `basisCents − bookedCents`, and 0 after a disposal. */
  bookValueCents: centsSchema,
  /** Still to be booked for years that are over (and open). */
  pendingCents: centsSchema,
  /**
   * No depreciation booked, not disposed, year of acquisition open: the asset can be removed
   * (refused after all when a payment of its receipt lies in a locked year).
   */
  removable: z.boolean(),
  /** Method, day, useful life and category can still change (no booking in a locked year). */
  editable: z.boolean(),
  schedule: z.array(assetScheduleYearSchema),
  createdAt: instantSchema,
  updatedAt: instantSchema,
});
export type Asset = z.infer<typeof assetSchema>;

export const assetListItemSchema = assetSchema.omit({ schedule: true });
export type AssetListItem = z.infer<typeof assetListItemSchema>;

export const ASSET_LIST_STATUSES = ['active', 'disposed', 'all'] as const;

/** `GET /assets` – newest acquisition first. */
export const assetListQuerySchema = z.object({
  status: z.enum(ASSET_LIST_STATUSES).default('all'),
  receiptId: idSchema.optional(),
});
export type AssetListQuery = z.infer<typeof assetListQuerySchema>;

export const assetListResponseSchema = z.object({ items: z.array(assetListItemSchema) });

export const assetPathSchema = z.object({ id: idSchema });

// ── creating and changing ──────────────────────────────────────────────────────────────────

/** The parts of an asset a person decides; method and useful life must go together. */
const assetTermsFields = {
  name: textSchema(200),
  /** The day of acquisition (delivery); default in the interface: the receipt's date. */
  acquiredOn: dateSchema,
  method: assetMethodSchema,
  /** Needed for `linear`; `null` for `gwg`; 12 (or `null`) for `one_year_digital`. */
  usefulLifeMonths: z.number().int().min(1).max(USEFUL_LIFE_MAX_MONTHS).nullable(),
  categoryId: idSchema,
  note: nullableTextSchema(1000).default(null),
  /**
   * R-BEL-08: the receipt states no VAT and the gross amount lies between 800 € and 952 €: the
   * person confirms that the price contains VAT and the net value is within 800 € – only then
   * is `gwg` accepted. Ignored otherwise.
   */
  lowValueConfirmed: z.boolean().default(false),
};

type AssetTerms = {
  method: AssetMethod;
  usefulLifeMonths: number | null;
};

function checkTerms(value: AssetTerms, ctx: z.RefinementCtx): void {
  if (value.method === 'linear' && value.usefulLifeMonths === null) {
    ctx.addIssue({ code: 'custom', path: ['usefulLifeMonths'], message: 'Required for linear' });
  }
  if (value.method === 'gwg' && value.usefulLifeMonths !== null) {
    ctx.addIssue({ code: 'custom', path: ['usefulLifeMonths'], message: 'Expected null for gwg' });
  }
  if (
    value.method === 'one_year_digital' &&
    value.usefulLifeMonths !== null &&
    value.usefulLifeMonths !== 12
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['usefulLifeMonths'],
      message: 'Expected 12 for one_year_digital',
    });
  }
}

/** `POST /assets` – an asset from an item of a finalized expense receipt (R-AFA-01). */
export const createAssetRequestSchema = z
  .object({ receiptId: idSchema, receiptItemId: idSchema, ...assetTermsFields })
  .superRefine(checkTerms);
export type CreateAssetRequest = z.infer<typeof createAssetRequestSchema>;

/**
 * `PUT /assets/:id` – the terms as a whole. Name and note can always change; day, method, useful
 * life and category only while no depreciation of the asset is in a locked year and it is not
 * disposed. Depreciation already booked in open years is corrected by bookings of the difference.
 */
export const updateAssetRequestSchema = z.object(assetTermsFields).superRefine(checkTerms);
export type UpdateAssetRequest = z.infer<typeof updateAssetRequestSchema>;

/**
 * `POST /assets/:id/dispose` (R-AFA-03). A `withdrawal` needs its value; 0 € only with
 * `zeroValueConfirmed` and a note saying why. `scrapped` has no proceeds. `invoiceId` only for a
 * `sale`: a finalized invoice of the workspace, named by no other disposal, without a payment in
 * a locked year.
 */
export const disposeAssetRequestSchema = z
  .object({
    kind: assetDisposalKindSchema,
    disposedOn: dateSchema,
    proceedsCents: centsSchema.min(0),
    invoiceId: idSchema.nullable().default(null),
    zeroValueConfirmed: z.boolean().default(false),
    note: nullableTextSchema(1000).default(null),
  })
  .superRefine((value, ctx) => {
    if (value.kind === 'scrapped' && value.proceedsCents !== 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['proceedsCents'],
        message: 'Expected 0 when scrapped',
      });
    }
    if (value.kind !== 'sale' && value.invoiceId !== null) {
      ctx.addIssue({ code: 'custom', path: ['invoiceId'], message: 'Only for a sale' });
    }
    if (value.kind === 'withdrawal' && value.proceedsCents === 0) {
      if (!value.zeroValueConfirmed) {
        ctx.addIssue({
          code: 'custom',
          path: ['zeroValueConfirmed'],
          message: 'A withdrawal at 0 must be confirmed',
        });
      }
      if (value.note === null) {
        ctx.addIssue({
          code: 'custom',
          path: ['note'],
          message: 'Say why the withdrawal is worth 0',
        });
      }
    }
  });
export type DisposeAssetRequest = z.infer<typeof disposeAssetRequestSchema>;

/** `GET /assets/prefill?receiptId=…&receiptItemId=…` – what the form starts with. */
export const assetPrefillQuerySchema = z.object({ receiptId: idSchema, receiptItemId: idSchema });

export const assetPrefillSchema = z.object({
  receiptId: idSchema,
  receiptItemId: idSchema,
  /** The item's description, else the other side of the receipt – a proposal for the name. */
  name: z.string().nullable(),
  /** The receipt's service day, else its date. */
  acquiredOn: dateSchema.nullable(),
  costCents: centsSchema.min(1),
  inputTaxCents: centsSchema.min(0).nullable(),
  privateSharePct: z.number().int().min(0).max(100),
  privateCents: centsSchema.min(0),
  classification: assetClassificationSchema,
  suggestedMethod: assetMethodSchema,
  /** The start category for depreciation of movable goods, if the workspace still has it. */
  suggestedCategoryId: idSchema.nullable(),
  /** The asset already made from this item, if any. */
  assetId: idSchema.nullable(),
});
export type AssetPrefill = z.infer<typeof assetPrefillSchema>;

// ── booking a year ─────────────────────────────────────────────────────────────────────────

const yearField = z.coerce.number().int().min(2020).max(2100);

/**
 * `POST /assets/depreciation/book` – books what is due of every asset up to and including
 * `year` ("jetzt buchen" at the year-end; a job does the same every night for past years).
 */
export const bookDepreciationRequestSchema = z.object({ year: yearField });
export type BookDepreciationRequest = z.infer<typeof bookDepreciationRequestSchema>;

export const bookDepreciationResultSchema = z.object({
  taxYear: z.number().int(),
  /** Allocations written. */
  bookings: z.number().int().min(0),
  /** Their sum, positive = expense. */
  amountCents: centsSchema,
});
export type BookDepreciationResult = z.infer<typeof bookDepreciationResultSchema>;

// ── the register (Anlageverzeichnis) ───────────────────────────────────────────────────────

/** `GET /assets/register?year=…` and `/assets/register/pdf?year=…`. */
export const assetRegisterQuerySchema = z.object({ year: yearField });

export const assetRegisterRowSchema = z.object({
  assetId: idSchema,
  name: z.string(),
  acquiredOn: dateSchema,
  categoryId: idSchema,
  categoryName: z.string().nullable(),
  method: assetMethodSchema,
  usefulLifeMonths: z.number().int().nullable(),
  costCents: centsSchema,
  basisCents: centsSchema,
  /** Book value on 1 January (0 when acquired in the year). */
  bookValueStartCents: centsSchema,
  /** The basis when acquired in the year, else 0. */
  additionCents: centsSchema,
  /** Depreciation of the year by the schedule. */
  depreciationCents: centsSchema,
  /** Of it booked so far. */
  bookedCents: centsSchema,
  disposedOn: dateSchema.nullable(),
  /** Residual book value written off at a disposal in the year. */
  disposalBookValueCents: centsSchema,
  proceedsCents: centsSchema.nullable(),
  /** Book value on 31 December (0 after a disposal). */
  bookValueEndCents: centsSchema,
});
export type AssetRegisterRow = z.infer<typeof assetRegisterRowSchema>;

export const assetRegisterTotalsSchema = z.object({
  bookValueStartCents: centsSchema,
  additionCents: centsSchema,
  depreciationCents: centsSchema,
  disposalBookValueCents: centsSchema,
  bookValueEndCents: centsSchema,
});

export const assetRegisterSchema = z.object({
  taxYear: z.number().int(),
  /** The year is locked: its numbers are final. */
  locked: z.boolean(),
  rows: z.array(assetRegisterRowSchema),
  totals: assetRegisterTotalsSchema,
  /** Depreciation of the year not booked yet – blocks closing the year. */
  pending: z.object({ assetCount: z.number().int().min(0), amountCents: centsSchema }),
});
export type AssetRegister = z.infer<typeof assetRegisterSchema>;

// ── errors ─────────────────────────────────────────────────────────────────────────────────

/** Why an item cannot become an asset. */
export const ASSET_ITEM_REASONS = [
  /** The receipt is a draft. */
  'not_finalized',
  /** The receipt is cancelled. */
  'cancelled',
  /** An income receipt. */
  'not_expense',
  /** The item has no amount. */
  'no_amount',
] as const;

export const ASSET_ERROR_CODES = [
  /** 409 – the receipt item cannot become an asset; `details.reason` (`ASSET_ITEM_REASONS`). */
  'ASSET_ITEM_NOT_ELIGIBLE',
  /** 409 – an asset was already made from the item; `details.assetId`. */
  'ASSET_ITEM_TAKEN',
  /** 409 – the action would change a locked year (R-ZUO-08); `details.taxYear`. */
  'ASSET_YEAR_LOCKED',
  /** 409 – the asset is disposed; nothing but name and note changes. No details. */
  'ASSET_DISPOSED',
  /** 409 – depreciation is booked: the asset can no longer be removed. No details. */
  'ASSET_HAS_BOOKINGS',
  /**
   * 409 – the invoice named for a sale cannot be its invoice: `details.reason` – `not_found`
   * (not a finalized invoice of the workspace), `taken` (another disposal names it). A payment
   * of it in a locked year answers `ASSET_YEAR_LOCKED`.
   */
  'ASSET_SALE_INVOICE_INVALID',
  /**
   * 409 – R-BEL-08: `gwg` (immediate write-off) only up to 800 € without VAT; `details` says why
   * (`assetLowValueLimitDetailsSchema`). The allowed treatment: `linear` over the useful life
   * (computer hardware and software: `one_year_digital`).
   */
  'ASSET_LOW_VALUE_LIMIT',
] as const;
export type AssetErrorCode = (typeof ASSET_ERROR_CODES)[number];

export const assetItemNotEligibleDetailsSchema = z.object({ reason: z.enum(ASSET_ITEM_REASONS) });
export const assetItemTakenDetailsSchema = z.object({ assetId: idSchema });
export const assetYearLockedDetailsSchema = z.object({ taxYear: z.number().int() });
export const assetSaleInvoiceInvalidDetailsSchema = z.object({
  reason: z.enum(['not_found', 'taken']),
});
export const assetLowValueLimitDetailsSchema = z.object({
  /** `above_limit` – over 800 € net; `confirmation_required` – `lowValueConfirmed` is missing. */
  reason: z.enum(['above_limit', 'confirmation_required']),
  /** The amount compared with the limit (see `assetClassificationSchema`). */
  netCents: centsSchema,
  netBasis: z.enum(['stated', 'gross']),
  limitCents: centsSchema,
});
