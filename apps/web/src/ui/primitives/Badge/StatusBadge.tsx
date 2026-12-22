import { Eye, FileX, Lock, Mail, Pencil, Repeat, TriangleAlert } from 'lucide-react';
import { uiText } from '../../i18n/de.ts';
import { Badge, type BadgeProps } from './Badge.tsx';
import {
  StatusAlert,
  StatusCancelled,
  StatusCheck,
  StatusCircle,
  StatusDashed,
  StatusEnded,
  StatusIgnored,
  StatusKey,
  StatusLikely,
  StatusPartial,
  StatusPaused,
} from './status-icons.ts';

// The fixed assignment of status → tone and symbol (components/Badge/README.md). Not chosen freely
// by the caller: the same status looks the same everywhere.
const STATUSES = {
  draft: { tone: 'neutral', icon: StatusDashed, text: 'statusDraft' },
  open: { tone: 'accent', icon: StatusCircle, text: 'statusOpen' },
  overdue: { tone: 'critical', icon: StatusAlert, text: 'statusOverdue' },
  partiallyPaid: { tone: 'warning', icon: StatusPartial, text: 'statusPartiallyPaid' },
  paid: { tone: 'positive', icon: StatusCheck, text: 'statusPaid' },
  cancelled: { tone: 'muted', icon: StatusCancelled, text: 'statusCancelled' },
  locked: { tone: 'strong', icon: Lock, text: 'statusLocked' },
  partiallyAssigned: { tone: 'warning', icon: StatusPartial, text: 'statusPartiallyAssigned' },
  assigned: { tone: 'positive', icon: StatusCheck, text: 'statusAssigned' },
  ignored: { tone: 'muted', icon: StatusIgnored, text: 'statusIgnored' },
  certain: { tone: 'positive', icon: StatusCheck, text: 'statusCertain' },
  likely: { tone: 'accent', icon: StatusLikely, text: 'statusLikely' },
  amountDiffers: {
    tone: 'warning',
    icon: TriangleAlert,
    text: 'statusAmountDiffers',
    variant: 'plain',
  },
  noReceipt: { tone: 'neutral', icon: FileX, text: 'statusNoReceipt', variant: 'plain' },
  subscriptionActive: { tone: 'positive', icon: Repeat, text: 'statusSubscriptionActive' },
  subscriptionPaused: { tone: 'neutral', icon: StatusPaused, text: 'statusSubscriptionPaused' },
  subscriptionEnded: { tone: 'muted', icon: StatusEnded, text: 'statusSubscriptionEnded' },
  roleOwner: { tone: 'strong', icon: StatusKey, text: 'roleOwner' },
  roleStaff: { tone: 'neutral', icon: Pencil, text: 'roleStaff' },
  roleReadOnly: { tone: 'muted', icon: Eye, text: 'roleReadOnly' },
  invited: { tone: 'accent', icon: Mail, text: 'statusInvited' },
} as const;

export type Status = keyof typeof STATUSES;

export const STATUS_KEYS = Object.keys(STATUSES) as readonly Status[];

export type StatusBadgeProps = Omit<BadgeProps, 'tone' | 'icon' | 'children'> & {
  status: Status;
  /** Overrides the default wording (for example another language). */
  children?: BadgeProps['children'];
};

export function StatusBadge({ status, variant, children, ...rest }: StatusBadgeProps) {
  const definition = STATUSES[status];
  const own = 'variant' in definition ? definition.variant : undefined;
  return (
    <Badge tone={definition.tone} icon={definition.icon} variant={variant ?? own} {...rest}>
      {children ?? uiText(definition.text)}
    </Badge>
  );
}
