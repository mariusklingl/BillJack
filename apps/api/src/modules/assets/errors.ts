// Errors of the assets module: stable codes from `ASSET_ERROR_CODES` (contracts). The shape of
// every `details` is a schema in the contract and pinned by an integration test.
import type { AssetErrorCode } from '@billjack/contracts';
import { AppError } from '../../kernel/index.ts';

const assetError = (code: AssetErrorCode, message: string, details?: Record<string, unknown>) =>
  new AppError(409, code, message, details);

export type ItemReason = 'not_finalized' | 'cancelled' | 'not_expense' | 'no_amount';

export const itemNotEligible = (reason: ItemReason): AppError =>
  assetError('ASSET_ITEM_NOT_ELIGIBLE', 'The receipt item cannot become an asset', { reason });

export const itemTaken = (assetId: string): AppError =>
  assetError('ASSET_ITEM_TAKEN', 'An asset was already made from the receipt item', { assetId });

export const yearLocked = (taxYear: number): AppError =>
  assetError('ASSET_YEAR_LOCKED', 'The year is locked', { taxYear });

export const disposed = (): AppError => assetError('ASSET_DISPOSED', 'The asset is disposed');

export const hasBookings = (): AppError =>
  assetError('ASSET_HAS_BOOKINGS', 'Depreciation of the asset is booked');

/** A field of the input is wrong in a way the schema alone cannot tell. */
export const invalidField = (path: string, message: string): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', { issues: [{ path, message }] });

/** R-BEL-08: an immediate write-off (`gwg`) only up to 800 € without VAT. */
export const lowValueLimit = (details: {
  reason: 'above_limit' | 'confirmation_required';
  netCents: number;
  netBasis: 'stated' | 'gross';
  limitCents: number;
}): AppError =>
  assetError(
    'ASSET_LOW_VALUE_LIMIT',
    'An immediate write-off is allowed up to 800 euros without VAT',
    details,
  );

/** R-AFA-03: the invoice named for a sale is not one (`not_found`) or another disposal has it. */
export const saleInvoiceInvalid = (reason: 'not_found' | 'taken'): AppError =>
  assetError('ASSET_SALE_INVOICE_INVALID', 'The invoice cannot be the sale invoice', { reason });
