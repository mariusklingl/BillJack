// "Today" for the interface (overdue days, default dates in the filter). Business days are
// `YYYY-MM-DD` strings; the date of the local clock is the one a person means.
export function today(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
