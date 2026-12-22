// The text a contact list searches in (CON-01).

export interface SearchTextParts {
  readonly displayName: string;
  readonly number: string | null;
  readonly firstName: string | null;
  readonly lastName: string | null;
  readonly organizationName: string | null;
  readonly cities: readonly string[];
  readonly emails: readonly string[];
}

/** Lower-case words: names, number, cities, e-mail addresses. */
export function buildSearchText(parts: SearchTextParts): string {
  return [
    parts.displayName,
    parts.number,
    parts.firstName,
    parts.lastName,
    parts.organizationName,
    ...parts.cities,
    ...parts.emails,
  ]
    .filter((value): value is string => value !== null && value !== '')
    .join(' ')
    .toLowerCase();
}

/** The words of a search input, lower case, without empty ones. */
export function searchWords(input: string): string[] {
  return input
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word !== '');
}
