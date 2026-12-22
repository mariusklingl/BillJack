// The EÜR form schema per tax year (R-EUR-02): which line of the form a stable internal position
// lands on. The files live in `euer-schema/<year>.json`; they are mirrored in `data/` (the domain
// package must not read outside of itself) and a test keeps both equal. A broken file fails the
// import – start and tests stop.
import {
  euerSchemaFileSchema,
  type CategoryDirection,
  type EuerLine,
  type EuerPlacement,
  type EuerSchemaFile,
} from '@billjack/contracts';
import { schema2025 } from './data/schema-2025.ts';
import { schema2026 } from './data/schema-2026.ts';

const SCHEMAS: readonly EuerSchemaFile[] = [schema2025, schema2026]
  .map((file) => euerSchemaFileSchema.parse(file))
  .sort((a, b) => a.taxYear - b.taxYear);

const LOADED_YEARS = new Set<number>();
for (const file of SCHEMAS) {
  if (LOADED_YEARS.has(file.taxYear)) throw new Error(`EÜR schema ${file.taxYear} loaded twice`);
  LOADED_YEARS.add(file.taxYear);
}

const KNOWN_POSITIONS: ReadonlySet<string> = new Set(
  SCHEMAS.flatMap((file) =>
    file.lines.flatMap((line) => (line.positionKey ? [line.positionKey] : [])),
  ),
);

export interface EuerSchemaResult {
  readonly schema: EuerSchemaFile;
  /** `true`: there is no schema of the asked year; this is the youngest one before it. */
  readonly fallback: boolean;
}

/** The years a schema file exists for, ascending. */
export function euerSchemaYears(): number[] {
  return SCHEMAS.map((file) => file.taxYear);
}

/**
 * The schema of a year; without one the youngest before it (`fallback`), and for a year before
 * the first file that first file (R-EUR-02: the display uses the schema of the previous year).
 */
export function euerSchemaFor(year: number): EuerSchemaResult {
  const exact = SCHEMAS.find((file) => file.taxYear === year);
  if (exact) return { schema: exact, fallback: false };
  const before = SCHEMAS.filter((file) => file.taxYear < year).at(-1);
  const chosen = before ?? SCHEMAS[0];
  if (!chosen) throw new Error('No EÜR schema is available');
  return { schema: chosen, fallback: true };
}

const placementOfLine = (file: EuerSchemaFile, line: EuerLine): EuerPlacement => ({
  taxYear: file.taxYear,
  lineNo: line.lineNo,
  kennzahl: line.kennzahl,
  label: line.label,
  verified: file.verified,
});

/** Line and code of a position in the form of a year (fallback applies); `null` if unknown. */
export function placementOf(positionKey: string, year: number): EuerPlacement | null {
  const { schema: file } = euerSchemaFor(year);
  const line = file.lines.find((candidate) => candidate.positionKey === positionKey);
  return line ? placementOfLine(file, line) : null;
}

export interface EuerPositionInfo {
  readonly key: string;
  readonly section: EuerLine['section'];
  readonly kind: EuerLine['kind'];
  readonly placement: EuerPlacement;
}

/** Every line of the year that carries a position, in the order of the form. */
export function listPositions(year: number): EuerPositionInfo[] {
  const { schema: file } = euerSchemaFor(year);
  return file.lines
    .toSorted((a, b) => a.lineNo - b.lineNo)
    .flatMap((line) =>
      line.positionKey
        ? [
            {
              key: line.positionKey,
              section: line.section,
              kind: line.kind,
              placement: placementOfLine(file, line),
            },
          ]
        : [],
    );
}

/** True if a position exists in the schema of any shipped year. */
export function isKnownPosition(positionKey: string): boolean {
  return KNOWN_POSITIONS.has(positionKey);
}

/**
 * Whether a position suits a direction: `euer.be.*` income, `euer.ba.*` expense, the private
 * positions their own direction. Sums and "thereof" positions are no booking targets.
 */
export function positionFitsDirection(positionKey: string, direction: CategoryDirection): boolean {
  switch (direction) {
    case 'income':
      return positionKey.startsWith('euer.be.');
    case 'expense':
      return positionKey.startsWith('euer.ba.');
    case 'private_withdrawal':
      return positionKey === 'euer.privat.entnahmen';
    case 'private_deposit':
      return positionKey === 'euer.privat.einlagen';
    case 'neutral':
      return false;
  }
}
