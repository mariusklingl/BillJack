// Pure business logic without I/O (docs/architecture.md §3).
// Sub-folders: one per business area (money, numbering, invoice, receipt, …).
export {
  addCents,
  allocateCents,
  divideRoundHalfUp,
  formatMoney,
  multiplyByQuantity,
  parseMoney,
  splitCents,
  type QuantityMilli,
} from './money/money.ts';
export {
  formatNumber,
  NUMBER_FORMAT_VARIABLES,
  validateNumberFormat,
  type NumberFormatProblem,
} from './numbering/format.ts';
export { isIsoDate, type IsoDate } from './shared/iso-date.ts';
export { imageSize, jpegSize, pngSize, type ImageSize } from './shared/image-size.ts';
export {
  missingCompanyRequirements,
  type CompanyRequirementInput,
} from './company/requirements.ts';
export {
  previousDay,
  taxStatusAt,
  withValidity,
  type TaxPeriodLike,
  type WithValidity,
} from './tax-status/tax-status.ts';
export {
  assessSmallBusinessGuard,
  isFoundingYearIn,
  priorYearOverLimit,
  thresholdLevelOf,
  percentOf,
  projectTurnover,
  worseLevel,
  type GuardInput,
} from './tax-status/guard.ts';
export * from './assets/index.ts';
export * from './contact/index.ts';
export * from './placeholders/index.ts';
export * from './euer/schema/index.ts';
export * from './euer/calc/index.ts';
export * from './invoice/index.ts';
export * from './bank-import/index.ts';
export * from './receipt/index.ts';
export * from './correction/index.ts';
export * from './matching/index.ts';
export * from './recurrence/index.ts';
export * from './payment-code/index.ts';
export * from './dunning/index.ts';
export * from './tax-reserve/index.ts';
export * from './digest/index.ts';
