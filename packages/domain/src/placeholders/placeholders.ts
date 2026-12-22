// Placeholders in text templates (SET-05): `{{document.number}}` is replaced by a value.
// Replacement is a single pass over the template and the values are inserted as plain text:
// a value containing `{{…}}` or HTML is never evaluated again and never interpreted
// (docs/security.md §6). Pure functions; the caller escapes the result for its output.
import { PLACEHOLDER_KEYS, PLACEHOLDER_PATTERN, type PlaceholderKey } from '@billjack/contracts';

const KNOWN: ReadonlySet<string> = new Set(PLACEHOLDER_KEYS);

export type PlaceholderValues = Partial<Record<PlaceholderKey, string | null | undefined>>;

export interface ResolvedPlaceholders {
  readonly text: string;
  /** Keys written in the text that are not placeholders of the system; left in place. */
  readonly unknown: string[];
  /** Known keys without a value; replaced by an empty text. */
  readonly missing: PlaceholderKey[];
}

export interface FoundPlaceholder {
  readonly key: string;
  readonly known: boolean;
}

const isKnown = (key: string): key is PlaceholderKey => KNOWN.has(key);

/** The distinct placeholders of a text in order of first appearance, e.g. for the editor. */
export function findPlaceholders(text: string): FoundPlaceholder[] {
  const found = new Map<string, FoundPlaceholder>();
  for (const match of text.matchAll(PLACEHOLDER_PATTERN)) {
    const key = match[1];
    if (key !== undefined && !found.has(key)) found.set(key, { key, known: isKnown(key) });
  }
  return [...found.values()];
}

/**
 * Replaces every `{{key}}` of a known key by its value. Unknown keys stay visible and are
 * reported in `unknown`; known keys without a value (or with an empty one) become an empty
 * text and are reported in `missing`.
 */
export function resolvePlaceholders(text: string, values: PlaceholderValues): ResolvedPlaceholders {
  const unknown = new Set<string>();
  const missing = new Set<PlaceholderKey>();
  const resolved = text.replace(PLACEHOLDER_PATTERN, (whole: string, key: string) => {
    if (!isKnown(key)) {
      unknown.add(key);
      return whole;
    }
    const value = values[key];
    if (value === undefined || value === null || value === '') {
      missing.add(key);
      return '';
    }
    return value;
  });
  return { text: resolved, unknown: [...unknown], missing: [...missing] };
}
