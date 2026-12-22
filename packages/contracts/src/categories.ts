import { z } from 'zod';
import { idSchema, instantSchema, nullableTextSchema, textSchema } from './common.ts';

// Booking categories and the EÜR form schema (RCP-06, SET-08; R-EUR-02, R-EUR-10).
// A category points to a stable internal position (`euer.ba.edv_laufend`), never to a line or
// a code of the form: lines move from year to year and codes are not unique in the form. The
// schema file of a tax year (`euer-schema/<year>.json`) translates position → line.

// ── EÜR form schema (one JSON file per tax year) ─────────────────────────────

export const euerPositionKeySchema = z.string().regex(/^euer\.[a-z]+\.[a-z0-9_]+$/);

export const EUER_SECTIONS = ['income', 'expense', 'result', 'private', 'info'] as const;
/** `value`: summed from bookings · `memo`: a "thereof" value, never summed · `sum`: computed. */
export const EUER_LINE_KINDS = ['value', 'memo', 'sum'] as const;

export const euerLineSchema = z.object({
  /** Line number in the official form of that year. */
  lineNo: z.number().int().min(1).max(999),
  /** The stable internal position; `null` for lines BillJack does not fill (shown, not used). */
  positionKey: euerPositionKeySchema.nullable(),
  /** The code of the form ("Kennzahl"), as printed; not unique within a form. */
  kennzahl: z
    .string()
    .regex(/^[0-9]{3}$/)
    .nullable(),
  label: textSchema(300),
  section: z.enum(EUER_SECTIONS),
  kind: z.enum(EUER_LINE_KINDS),
  /** For `sum`: the lines added (`+`) and subtracted (`-`), by line number. */
  sumOf: z
    .array(z.object({ lineNo: z.number().int().min(1), sign: z.enum(['+', '-']) }))
    .optional(),
});
export type EuerLine = z.infer<typeof euerLineSchema>;

export const euerSchemaFileSchema = z
  .object({
    taxYear: z.number().int().min(2020).max(2100),
    /** `true` only after the lines were compared with the official form of that year (R-EUR-02). */
    verified: z.boolean(),
    /** Where the lines were read from, e.g. "Anlage EÜR 2025 (BMF)". */
    source: textSchema(300),
    lines: z.array(euerLineSchema).min(1),
  })
  .superRefine((file, ctx) => {
    const lineNos = new Set<number>();
    const positions = new Set<string>();
    file.lines.forEach((line, index) => {
      if (lineNos.has(line.lineNo)) {
        ctx.addIssue({
          code: 'custom',
          path: ['lines', index, 'lineNo'],
          message: 'Duplicate line',
        });
      }
      lineNos.add(line.lineNo);
      if (line.positionKey !== null) {
        if (positions.has(line.positionKey)) {
          ctx.addIssue({
            code: 'custom',
            path: ['lines', index, 'positionKey'],
            message: 'A position maps to exactly one line of a year',
          });
        }
        positions.add(line.positionKey);
      }
      if ((line.kind === 'sum') !== (line.sumOf !== undefined)) {
        ctx.addIssue({
          code: 'custom',
          path: ['lines', index, 'sumOf'],
          message: 'Exactly the sum lines carry a formula',
        });
      }
    });
    file.lines.forEach((line, index) => {
      for (const part of line.sumOf ?? []) {
        if (!lineNos.has(part.lineNo)) {
          ctx.addIssue({
            code: 'custom',
            path: ['lines', index, 'sumOf'],
            message: `Unknown line ${String(part.lineNo)} in the formula`,
          });
        }
      }
    });
  });
export type EuerSchemaFile = z.infer<typeof euerSchemaFileSchema>;

/** Where a position stands in the form of a year – what the interface shows next to a category. */
export const euerPlacementSchema = z.object({
  taxYear: z.number().int(),
  lineNo: z.number().int(),
  kennzahl: z.string().nullable(),
  label: z.string(),
  /** `false`: the schema of that year is not checked against the official form yet. */
  verified: z.boolean(),
});
export type EuerPlacement = z.infer<typeof euerPlacementSchema>;

/** `GET /categories/euer-positions?year=` – the positions a category of one's own can point to. */
export const euerPositionSchema = z.object({
  key: euerPositionKeySchema,
  section: z.enum(EUER_SECTIONS),
  kind: z.enum(EUER_LINE_KINDS),
  placement: euerPlacementSchema,
});
export const euerPositionsQuerySchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100).optional(),
});
export const euerPositionsResponseSchema = z.object({
  taxYear: z.number().int(),
  verified: z.boolean(),
  items: z.array(euerPositionSchema),
});

// ── categories ───────────────────────────────────────────────────────────────

/** `neutral`: a movement without effect on the EÜR (transfer between own accounts). */
export const CATEGORY_DIRECTIONS = [
  'income',
  'expense',
  'private_withdrawal',
  'private_deposit',
  'neutral',
] as const;
export const categoryDirectionSchema = z.enum(CATEGORY_DIRECTIONS);
export type CategoryDirection = z.infer<typeof categoryDirectionSchema>;

/** Details a receipt of this category must carry (R-EUR-10 and own-receipt rules). */
export const CATEGORY_DETAIL_KEYS = [
  'occasion',
  'participants',
  'place',
  'recipient',
  'kilometers',
  'route',
  'days',
] as const;
export const categoryDetailKeySchema = z.enum(CATEGORY_DETAIL_KEYS);

/** Groups of the picker, in display order. */
export const CATEGORY_GROUPS = [
  'income',
  'services',
  'it',
  'office',
  'travel',
  'marketing',
  'advice',
  'assets',
  'taxes',
  'other',
  'private',
  'neutral',
] as const;
export const categoryGroupSchema = z.enum(CATEGORY_GROUPS);

export const categorySchema = z.object({
  id: idSchema,
  /** Stable key of a start category (`software_subscriptions`); `null` for own categories. */
  key: z.string().nullable(),
  name: z.string(),
  /** The explanation shown in the picker: what belongs here, what does not. */
  description: z.string().nullable(),
  group: categoryGroupSchema,
  direction: categoryDirectionSchema,
  /** `null` only for `neutral`. */
  euerPosition: euerPositionKeySchema.nullable(),
  /** The "thereof" position that is reported in addition (R-EUR-03); rarely set. */
  euerPositionMemo: euerPositionKeySchema.nullable(),
  /** Line and code in the form of the asked year; `null` for `neutral` or an unknown position. */
  placement: euerPlacementSchema.nullable(),
  /** May be booked directly on a bank line, without a receipt. */
  allowsDirect: z.boolean(),
  /** Receipts of this category are regularly recurring by default (R-EUR-06). */
  isRecurringDefault: z.boolean(),
  /** Suggested private share in percent (0–100), e.g. for a phone contract. */
  defaultPrivateSharePct: z.number().int().min(0).max(100),
  requiredDetails: z.array(categoryDetailKeySchema),
  /** Start categories can be renamed and archived, not deleted or re-pointed. */
  isSystem: z.boolean(),
  /** A favourite of the signed-in member. */
  isFavorite: z.boolean(),
  archivedAt: instantSchema.nullable(),
});
export type Category = z.infer<typeof categorySchema>;

/** `GET /categories` – the whole list (a workspace has a few dozen). */
export const categoryListQuerySchema = z.object({
  direction: categoryDirectionSchema.optional(),
  archived: z.enum(['exclude', 'only', 'include']).default('exclude'),
  /** Tax year for `placement`; default: the current year. */
  year: z.coerce.number().int().min(2020).max(2100).optional(),
});
export const categoryListResponseSchema = z.object({
  taxYear: z.number().int(),
  items: z.array(categorySchema),
});

const ownCategoryFields = {
  name: textSchema(120),
  description: nullableTextSchema(1000),
  group: categoryGroupSchema,
  allowsDirect: z.boolean(),
  isRecurringDefault: z.boolean(),
  defaultPrivateSharePct: z.number().int().min(0).max(100),
};

/**
 * `POST /categories` (`manage`) – a category of one's own. Needs a position unless it is
 * `neutral`; the position must exist in the schema (`CATEGORY_EUER_POSITION_UNKNOWN`) and fit
 * the direction.
 */
export const createCategoryRequestSchema = z
  .object({
    ...ownCategoryFields,
    direction: categoryDirectionSchema,
    euerPosition: euerPositionKeySchema.nullable(),
  })
  .refine((value) => (value.direction === 'neutral') === (value.euerPosition === null), {
    path: ['euerPosition'],
    message: 'Every category except a neutral one needs an EÜR position',
  });
export type CreateCategoryRequest = z.infer<typeof createCategoryRequestSchema>;

/**
 * `PATCH /categories/:id` (`manage`). Direction and position of a start category stay as they
 * are (`CATEGORY_SYSTEM_READONLY`); of an own category the position can change as long as no
 * booking uses it (a direct booking, an item of a finalized receipt, a fixed asset) – after
 * that `CATEGORY_IN_USE`.
 */
export const updateCategoryRequestSchema = z.object({
  ...ownCategoryFields,
  euerPosition: euerPositionKeySchema.nullable(),
});
export type UpdateCategoryRequest = z.infer<typeof updateCategoryRequestSchema>;

/** `PUT /categories/:id/favorite` (`read` – a personal mark of the member). */
export const setCategoryFavoriteRequestSchema = z.object({ favorite: z.boolean() });

export const CATEGORY_ERROR_CODES = [
  /** Direction, position or deletion of a start category. */
  'CATEGORY_SYSTEM_READONLY',
  /** The position is not part of the schema, or does not fit the direction. */
  'CATEGORY_EUER_POSITION_UNKNOWN',
  /** A booking uses the category: its EÜR position stays (R-EUR-02). */
  'CATEGORY_IN_USE',
] as const;
export type CategoryErrorCode = (typeof CATEGORY_ERROR_CODES)[number];
