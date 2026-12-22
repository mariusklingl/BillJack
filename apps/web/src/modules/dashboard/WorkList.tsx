// The entries of the worklist: severity (symbol + word), what to do, why, and the way there.
// Used by the page "Zu erledigen" and by the preview on the overview.
import { type WorkItem, type WorkItemSeverity } from '@billjack/contracts';
import { CircleAlert, Info, TriangleAlert } from 'lucide-react';
import { Badge, formatDate, type IconComponent } from '../../ui/index.ts';
import { AppLink } from './AppLink.tsx';
import { dashboardText } from './dashboard.messages.ts';

const SEVERITY = {
  urgent: { tone: 'critical', icon: CircleAlert, word: () => dashboardText('severityUrgent') },
  warning: { tone: 'warning', icon: TriangleAlert, word: () => dashboardText('severityWarning') },
  info: { tone: 'neutral', icon: Info, word: () => dashboardText('severityInfo') },
} as const satisfies Record<
  WorkItemSeverity,
  { tone: 'critical' | 'warning' | 'neutral'; icon: IconComponent; word: () => string }
>;

export function WorkList({
  items,
  label,
}: {
  readonly items: readonly WorkItem[];
  readonly label: string;
}) {
  return (
    <ul aria-label={label} className="m-0 flex list-none flex-col p-0">
      {items.map((item) => {
        const severity = SEVERITY[item.severity];
        return (
          <li
            key={item.key}
            data-kind={item.kind}
            className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-hairline border-line py-3 pe-3 last:border-b-0"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              {/* The title already names how many it stands for ("6 Rechnungsentwürfe …"). */}
              <span className="text-body-strong">{item.title}</span>
              {item.detail ? <span className="text-meta text-muted">{item.detail}</span> : null}
              {item.dueDate ? (
                <span className="text-meta text-muted">
                  {dashboardText('workDue', { date: formatDate(item.dueDate) })}
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-3">
              <Badge tone={severity.tone} icon={severity.icon}>
                {severity.word()}
              </Badge>
              <AppLink href={item.href} className="text-body-strong text-accent-text">
                {dashboardText('workOpen')}
                <span className="sr-only"> – {item.title}</span>
              </AppLink>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
