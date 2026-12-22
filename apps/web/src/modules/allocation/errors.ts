// The German wording of the answers of the allocation API (codes and `details` from the contract
// `ALLOCATION_ERROR_CODES`). `details` is read with the schemas of the contract, never trusted.
import {
  allocationDiscountNotAllowedDetailsSchema,
  allocationExceedsDocumentDetailsSchema,
  allocationExceedsTransactionDetailsSchema,
  allocationPeriodLockedDetailsSchema,
  allocationRefundExceedsPaidDetailsSchema,
  allocationWriteoffLimitDetailsSchema,
} from '@billjack/contracts';
import { isApiError } from '../../api/index.ts';
import { apiErrorNotice, type ErrorNotice } from '../../forms/index.ts';
import { formatMoney } from '../../ui/index.ts';
import { allocationText } from './allocation.messages.ts';

/** What the interface knows about a refused action; `lockedYear` switches the actions off. */
export type AllocationNotice = ErrorNotice & { readonly lockedYear?: number };

export function allocationNotice(error: unknown): AllocationNotice {
  if (!isApiError(error)) return apiErrorNotice(error);
  switch (error.code) {
    case 'ALLOCATION_EXCEEDS_TRANSACTION': {
      const details = allocationExceedsTransactionDetailsSchema.safeParse(error.details);
      return {
        title: allocationText('errExceedsTransaction'),
        text: details.success
          ? allocationText('errExceedsTransactionText', {
              amount: formatMoney(details.data.openCents),
            })
          : undefined,
      };
    }
    case 'ALLOCATION_EXCEEDS_DOCUMENT': {
      const details = allocationExceedsDocumentDetailsSchema.safeParse(error.details);
      return {
        title: allocationText('errExceedsDocument'),
        text: details.success
          ? allocationText('errExceedsDocumentText', {
              amount: formatMoney(details.data.openCents),
            })
          : undefined,
      };
    }
    case 'ALLOCATION_DIRECTION_MISMATCH':
      return {
        title: allocationText('errDirection'),
        text: allocationText('errDirectionText'),
      };
    case 'ALLOCATION_TARGET_NOT_OPEN':
      return { title: allocationText('errTargetNotOpen'), text: allocationText('errTargetText') };
    case 'ALLOCATION_TRANSACTION_NOT_OPEN':
      return {
        title: allocationText('errTransactionNotOpen'),
        text: allocationText('errTransactionText'),
      };
    case 'ALLOCATION_PERIOD_LOCKED': {
      const details = allocationPeriodLockedDetailsSchema.safeParse(error.details);
      return details.success
        ? {
            title: allocationText('errLocked', { year: details.data.taxYear }),
            text: allocationText('errLockedText'),
            lockedYear: details.data.taxYear,
          }
        : { title: allocationText('errLockedNoYear'), text: allocationText('errLockedText') };
    }
    case 'ALLOCATION_ALREADY_REVERSED':
      return { title: allocationText('errAlreadyReversed') };
    case 'ALLOCATION_IS_REVERSAL':
      return { title: allocationText('errIsReversal') };
    case 'ALLOCATION_DIRECT_NOT_ALLOWED':
      return { title: allocationText('errDirectNotAllowed') };
    case 'ALLOCATION_WRITEOFF_LIMIT': {
      const details = allocationWriteoffLimitDetailsSchema.safeParse(error.details);
      if (!details.success) return { title: allocationText('errWriteoffLimitPlain') };
      return details.data.limitCents === 0
        ? { title: allocationText('errWriteoffOff'), text: allocationText('errWriteoffOffText') }
        : {
            title: allocationText('errWriteoffLimit', {
              limit: formatMoney(details.data.limitCents),
              rest: formatMoney(details.data.restCents),
            }),
            text: allocationText('errWriteoffLimitText'),
          };
    }
    case 'ALLOCATION_DISCOUNT_NOT_ALLOWED': {
      // R-ZUO-09: Skonto only together with a payment and at most 10 % of the gross.
      const details = allocationDiscountNotAllowedDetailsSchema.safeParse(error.details);
      if (!details.success) return { title: allocationText('errDiscountPlain') };
      return details.data.reason === 'no_payment'
        ? { title: allocationText('errDiscountNoPayment'), text: allocationText('errDiscountText') }
        : {
            title: allocationText('errDiscountLimit', {
              limit: formatMoney(details.data.limitCents),
              rest: formatMoney(details.data.restCents),
            }),
            text: allocationText('errDiscountText'),
          };
    }
    case 'ALLOCATION_REFUND_EXCEEDS_PAID': {
      const details = allocationRefundExceedsPaidDetailsSchema.safeParse(error.details);
      return {
        title: allocationText('errRefund'),
        text: details.success
          ? allocationText('errRefundText', { amount: formatMoney(details.data.paidCents) })
          : undefined,
      };
    }
    case 'ALLOCATION_SUGGESTION_NOT_OPEN':
      return {
        title: allocationText('errSuggestionNotOpen'),
        text: allocationText('errSuggestionText'),
      };
    case 'IMMUTABLE':
      return { title: allocationText('errImmutable'), text: allocationText('errImmutableText') };
    default:
      return apiErrorNotice(error);
  }
}
