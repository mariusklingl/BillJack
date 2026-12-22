// Normalizing what banks deliver: references and counterparty names are written by people and
// card terminals, so they are compared loosely – case, punctuation and legal forms do not count.

/** Lower case, letters and digits only, single spaces. */
export function normalizeText(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * The pattern that finds a document number in a reference, tolerant of the ways people write it
 * (`Re- 675`, `RE 677`, `RE -678`, `RE.681`, `re675`): letter and digit runs of the number in
 * order, anything of space, dot, dash, underscore, slash, hash or colon between them, leading
 * zeros optional. It never matches inside a longer word or number. Numbers shorter than three
 * letters and digits give no pattern – they would match too much.
 *
 * The pattern is built from the stored document number (letters and digits only); nothing the
 * user types becomes part of a regular expression.
 */
export function documentNumberPattern(number: string | null | undefined): RegExp | null {
  if (!number) return null;
  const runs = number.normalize('NFKC').match(/\p{L}+|\p{N}+/gu);
  if (!runs || runs.join('').length < 3) return null;
  const isDigits = (run: string) => /^\p{N}+$/u.test(run);
  const parts = runs.map((run) => (isDigits(run) ? `0*${run.replace(/^0+(?=\p{N})/u, '')}` : run));
  const first = runs[0] ?? '';
  const last = runs[runs.length - 1] ?? '';
  const before = isDigits(first) ? '(?<!\\p{N})' : '(?<!\\p{L})';
  const after = isDigits(last) ? '(?!\\p{N})' : '(?!\\p{L})';
  return new RegExp(`${before}${parts.join('[\\s.\\-_/#:]*')}${after}`, 'iu');
}

/** True when the reference mentions the document number (see `documentNumberPattern`). */
export function referenceMentions(
  reference: string | null | undefined,
  number: string | null | undefined,
): boolean {
  if (!reference) return false;
  const pattern = documentNumberPattern(number);
  return pattern !== null && pattern.test(reference.normalize('NFKC'));
}

/** Words that say nothing about who a party is. */
const NAME_NOISE = new Set([
  'gmbh',
  'mbh',
  'ag',
  'ug',
  'kg',
  'ohg',
  'gbr',
  'se',
  'ek',
  'co',
  'und',
  'haftungsbeschränkt',
  'inc',
  'ltd',
  'llc',
  'limited',
  'the',
  'www',
  'com',
  'de',
]);

function nameTokens(value: string | null | undefined): string[] {
  return normalizeText(value)
    .split(' ')
    .filter((token) => token.length >= 3 && !NAME_NOISE.has(token));
}

/**
 * Two names of a party look alike: they share a meaningful word (`CLOUDHOST*AG` ↔ `Cloudhost
 * AG`), or one written without spaces contains the other (`NORDHANDELJENSEN` ↔ `Nordhandel
 * Jensen`). Legal forms and short words do not count.
 */
export function namesSimilar(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = nameTokens(a);
  const right = nameTokens(b);
  if (left.length === 0 || right.length === 0) return false;
  const rightSet = new Set(right);
  if (left.some((token) => rightSet.has(token))) return true;
  const joinedLeft = left.join('');
  const joinedRight = right.join('');
  return (
    (joinedLeft.length >= 5 && joinedRight.includes(joinedLeft)) ||
    (joinedRight.length >= 5 && joinedLeft.includes(joinedRight))
  );
}
