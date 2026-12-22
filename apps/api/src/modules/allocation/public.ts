// What other modules may use from allocation (EÜR 4.2, year-end, dashboard, UI aggregations).
export { bookDepreciation, type DepreciationInput } from './allocate.ts';
export { findInconsistencies, type Inconsistency } from './consistency.ts';
export {
  isYearLocked,
  listAllocationsFor,
  listDepreciations,
  listRecognizedParts,
  listYearLocks,
  lockYear,
  sumByCategory,
  unallocatedTransactions,
  unallocatedTransactionSummary,
  unpaidReceipts,
  type AllocationOwner,
  type DepreciationEntry,
  type RecognizedPart,
} from './ledger.ts';
