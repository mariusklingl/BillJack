export { parseDecimalCents } from './amount.ts';
export {
  accountBalance,
  bankBalanceDifference,
  lowestDailyBalance,
  type DailySum,
} from './balance.ts';
export {
  decodeXmlText,
  readCamt053,
  type CamtEntry,
  type CamtEntryResult,
  type CamtInvalidEntry,
  type CamtReadResult,
  type CamtRefusal,
  type CamtStatement,
} from './camt053.ts';
export {
  confirmationsInForce,
  coverageGapsOfYear,
  findCoverageGaps,
  mergeRanges,
  type ConfirmedRange,
  type CoverageConfirmationInput,
  type CoverageGapOfDays,
  type CoverageImport,
  type CoverageInput,
  type CoverageReport,
  type DayRange,
} from './coverage.ts';
export { readCsv, type CsvRecord } from './csv.ts';
export {
  DEFAULT_DEBIT_VALUES,
  detectCsvLayout,
  detectEncoding,
  headerKey,
  suggestFormats,
  suggestMapping,
  type CsvLayout,
  type MappingDraft,
} from './csv-layout.ts';
export {
  columnsOutsideHeader,
  decodeCsvBytes,
  headerSignatureInput,
  mappedColumns,
  normalizeHeaderCell,
  parseCsvAmount,
  parseCsvDate,
  KNOWN_CREDIT_MARKERS,
  KNOWN_DEBIT_MARKERS,
  normalizeMarker,
  readMappedCsv,
  readMappedRow,
  sameHeader,
  splitCsvTable,
  type CsvTable,
  type MappedLine,
  type MappedReadResult,
  type MappedRowResult,
  type SplitResult,
} from './mapped-csv.ts';
export {
  CAMT053_VERSIONS,
  isZipArchive,
  sniffBankFile,
  type Camt053Version,
  type SniffedFile,
} from './format.ts';
export {
  fingerprintInput,
  planImport,
  sequenceRows,
  type ImportPlan,
  type PlannableRow,
} from './fingerprint.ts';
export { n26Profile, N26_HEADER } from './n26.ts';
export type { ImportProfile, ParsedMovement, RowResult } from './profile.ts';
export { headerMatches, readImportFile, type ReadFileResult, type ReadRow } from './read-file.ts';
export { transactionSearchText } from './search-text.ts';

import { n26Profile } from './n26.ts';
import type { ImportProfile } from './profile.ts';

/** The profile for an `importProfile` value of a payment account. */
export function importProfileOf(id: string): ImportProfile | null {
  return id === n26Profile.id ? n26Profile : null;
}
