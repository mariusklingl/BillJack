import { z } from 'zod';
import { assetMethodSchema } from '../assets.ts';
import { centsSchema, dateSchema, idSchema } from '../common.ts';
import { defineEvent } from './define.ts';

// Events of the assets module. Only IDs, days, years, amounts in cents and
// fixed values – never the name or note of an asset.

/** An asset was made from a receipt item (R-AFA-01). */
export const AssetCreated = defineEvent(
  'asset.created',
  1,
  z.object({
    assetId: idSchema,
    receiptId: idSchema,
    receiptItemId: idSchema,
    acquiredOn: dateSchema,
    basisCents: centsSchema,
    method: assetMethodSchema,
  }),
);

/** Name, note or the terms of an asset changed. */
export const AssetUpdated = defineEvent(
  'asset.updated',
  1,
  z.object({
    assetId: idSchema,
    acquiredOn: dateSchema,
    method: assetMethodSchema,
    usefulLifeMonths: z.number().int().nullable(),
    /** Day, method, useful life or category changed – the schedule is a new one. */
    termsChanged: z.boolean(),
  }),
);

/** An asset without any booking was removed. */
export const AssetRemoved = defineEvent('asset.removed', 1, z.object({ assetId: idSchema }));

/** Depreciation of an asset was booked for a year (one allocation; negative delta = correction). */
export const DepreciationBooked = defineEvent(
  'asset.depreciation_booked',
  1,
  z.object({
    assetId: idSchema,
    allocationId: idSchema,
    taxYear: z.number().int(),
    /** Positive = expense; negative = a correction of too much depreciation. */
    amountCents: centsSchema,
  }),
);

/** An asset left the business (R-AFA-03). */
export const AssetDisposed = defineEvent(
  'asset.disposed',
  1,
  z.object({
    assetId: idSchema,
    disposedOn: dateSchema,
    proceedsCents: centsSchema,
    bookValueCents: centsSchema,
  }),
);
