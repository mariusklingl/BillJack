/**
 * Folds text for searching: lower case, "ä" = "ae", "ß" = "ss", accents dropped. Returns the folded
 * text and, for every folded character, the index of the original character it came from, so a
 * match can be highlighted in the original.
 */
export function fold(text: string): { folded: string; origin: number[] } {
  let folded = '';
  const origin: number[] = [];
  let index = 0;
  for (const char of text) {
    const part = char
      .toLowerCase()
      .replace('ä', 'ae')
      .replace('ö', 'oe')
      .replace('ü', 'ue')
      .replace('ß', 'ss')
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '');
    for (let i = 0; i < part.length; i += 1) origin.push(index);
    folded += part;
    index += char.length;
  }
  return { folded, origin };
}

/** Does any of the texts contain the query, ignoring case and umlaut spelling? */
export function matches(query: string, ...texts: (string | undefined)[]): boolean {
  const needle = fold(query.trim()).folded;
  if (needle === '') return true;
  return texts.some((text) => text !== undefined && fold(text).folded.includes(needle));
}

/** Splits `text` into the part before, the match and the part after (for a bold match). */
export function splitMatch(
  query: string,
  text: string,
): { before: string; hit: string; after: string } | null {
  const needle = fold(query.trim()).folded;
  if (needle === '') return null;
  const { folded, origin } = fold(text);
  const at = folded.indexOf(needle);
  if (at < 0) return null;
  const start = origin[at] ?? 0;
  const lastOrigin = origin[at + needle.length - 1] ?? start;
  // The end is the end of the last original character involved.
  let end = lastOrigin;
  const chars = [...text];
  let pos = 0;
  for (const char of chars) {
    if (pos === lastOrigin) {
      end = pos + char.length;
      break;
    }
    pos += char.length;
  }
  return { before: text.slice(0, start), hit: text.slice(start, end), after: text.slice(end) };
}
