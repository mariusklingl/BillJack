// Sizes and instants as the delivery module shows them.

/** `84 KB`, `1,2 MB`. */
export function fileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${String(Math.max(1, Math.round(bytes / 1024)))} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`;
}

const instant = new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short' });

/** An instant of the API (`2027-03-05T09:30:00.000Z`) in local time: `05.03.27, 10:30`. */
export function formatInstant(value: string): string {
  return instant.format(new Date(value));
}
