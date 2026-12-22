// The next dates of a template with what each bills: a period, or the date as service date.
import { formatDate } from '../../ui/index.ts';
import { recurringText } from './recurring.messages.ts';

export type UpcomingDate = {
  readonly date: string;
  readonly start: string | null;
  readonly end: string | null;
};

export function UpcomingDates({ dates }: { dates: readonly UpcomingDate[] }) {
  if (dates.length === 0) {
    return <p className="text-meta text-muted m-0">{recurringText('previewEmpty')}</p>;
  }
  return (
    <ol
      aria-label={recurringText('previewTitle')}
      className="m-0 flex list-none flex-col gap-3 p-0"
    >
      {dates.map((occurrence) => (
        <li key={occurrence.date} className="flex flex-col">
          <span className="text-body-strong">{formatDate(occurrence.date)}</span>
          <span className="text-meta text-muted">
            {occurrence.start && occurrence.end
              ? recurringText('previewPeriod', {
                  from: formatDate(occurrence.start),
                  to: formatDate(occurrence.end),
                })
              : recurringText('previewServiceDate', { date: formatDate(occurrence.date) })}
          </span>
        </li>
      ))}
    </ol>
  );
}
