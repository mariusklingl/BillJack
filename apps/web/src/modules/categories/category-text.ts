// Small text helpers of the categories module: the EÜR line as a person reads it, and the
// folded search of the picker (case, umlauts and accents do not matter).
import type { EuerPlacement } from '@billjack/contracts';
import { categoryText } from './categories.messages.ts';

/** "Zeile 50 · Kz 228"; without a code only the line. */
export function euerLineText(placement: Pick<EuerPlacement, 'lineNo' | 'kennzahl'>): string {
  return placement.kennzahl
    ? categoryText('euerLine', { line: placement.lineNo, code: placement.kennzahl })
    : categoryText('euerLineNoCode', { line: placement.lineNo });
}

/** Lower case, "ä" = "ae", "ß" = "ss", accents dropped. */
export function fold(text: string): string {
  return text
    .toLowerCase()
    .replaceAll('ä', 'ae')
    .replaceAll('ö', 'oe')
    .replaceAll('ü', 'ue')
    .replaceAll('ß', 'ss')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
}

/** Every word of the query is part of the name or the explanation. */
export function matchesQuery(query: string, ...texts: (string | null)[]): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = fold(texts.filter((text) => text !== null).join(' '));
  return words.every((word) => haystack.includes(word));
}
