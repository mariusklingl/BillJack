// The timeline of a contact, an invoice or a receipt, from the activities the server wrote while
// the events came in. Newest on top; older ones come with a button.
import type { Activity, ActivityEntityType } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useApiClient } from '../../api/index.ts';
import {
  EmptyState,
  formatMoneySigned,
  Skeleton,
  Timeline,
  type TimelineItem,
  type TimelineKind,
} from '../../ui/index.ts';
import { activityOptions } from './api.ts';
import { searchText, type searchMessages } from './search.messages.ts';

const FIRST_PAGE = 20;
const WHOLE_TIMELINE = 200;

const kindWord = (activity: Activity): string => {
  if (activity.entityType === 'receipt') return searchText('kindReceipt');
  if (activity.ref.documentKind !== 'correction') return searchText('kindInvoice');
  return activity.ref.correctionKind === 'cancellation'
    ? searchText('kindCancellation')
    : searchText('kindCorrection');
};

// The technical names of the contact fields (as the server reports them) and their words.
const CONTACT_FIELD = {
  number: 'fieldNumber',
  kind: 'fieldKind',
  displayName: 'fieldDisplayName',
  salutation: 'fieldSalutation',
  title: 'fieldTitle',
  firstName: 'fieldFirstName',
  lastName: 'fieldLastName',
  nameAddition: 'fieldNameAddition',
  organizationName: 'fieldOrganizationName',
  position: 'fieldPosition',
  formOfAddress: 'fieldFormOfAddress',
  paymentTermDays: 'fieldPaymentTermDays',
  isBusiness: 'fieldIsBusiness',
  roles: 'fieldRoles',
  parentOrganizationId: 'fieldParentOrganization',
  vatId: 'fieldVatId',
  notes: 'fieldNotes',
  customFields: 'fieldCustomFields',
  addresses: 'fieldAddresses',
  channels: 'fieldChannels',
  bankAccounts: 'fieldBankAccounts',
} as const satisfies Record<string, keyof typeof searchMessages>;

/** The names of changed fields in words; an unknown field is named neutrally, never by its key. */
function fieldWords(fields: readonly string[]): string {
  const words = fields.map((field) =>
    Object.hasOwn(CONTACT_FIELD, field)
      ? searchText(CONTACT_FIELD[field as keyof typeof CONTACT_FIELD])
      : searchText('fieldOther'),
  );
  return [...new Set(words)].join(', ');
}

type Shown = { kind: TimelineKind; title: ReactNode; detail?: ReactNode };

/** What an activity says, in words; the numbers come from the activity, never from a text. */
export function describe(activity: Activity): Shown {
  const { ref } = activity;
  const word = kindWord(activity);
  const money = ref.amountCents === undefined ? null : formatMoneySigned(ref.amountCents);
  switch (activity.kind) {
    case 'contact_created':
      return { kind: 'created', title: searchText('contactCreated') };
    case 'contact_updated':
      return {
        kind: 'created',
        title: searchText('contactUpdated'),
        ...(ref.fields?.length
          ? { detail: searchText('contactUpdatedFields', { fields: fieldWords(ref.fields) }) }
          : {}),
      };
    case 'contact_archived':
      return { kind: 'cancelled', title: searchText('contactArchived') };
    case 'contact_unarchived':
      return { kind: 'created', title: searchText('contactUnarchived') };
    case 'document_finalized':
      return {
        kind: 'committed',
        title: ref.number
          ? searchText('finalized', { kind: word, number: ref.number })
          : searchText('finalizedNoNumber', { kind: word }),
        ...(money ? { detail: money } : {}),
      };
    case 'document_sent':
      return { kind: 'sent', title: searchText('sent', { kind: word }) };
    case 'document_send_failed':
      return { kind: 'send-failed', title: searchText('sendFailed') };
    case 'payment_allocated':
      return {
        kind: 'payment-matched',
        title: searchText('allocated'),
        ...(money ? { detail: searchText('allocatedAmount', { amount: money }) } : {}),
      };
    case 'payment_released':
      return {
        kind: 'match-removed',
        title: searchText('released'),
        ...(money ? { detail: money } : {}),
      };
    case 'document_paid':
      return { kind: 'payment-matched', title: searchText('paid') };
    case 'document_cancelled':
      return {
        kind: 'cancelled',
        title: searchText('cancelled', {
          kind:
            activity.entityType === 'receipt'
              ? searchText('kindReceipt')
              : searchText('kindInvoice'),
        }),
      };
    case 'document_corrected':
      return {
        kind: 'cancelled',
        title: searchText('corrected'),
        ...(ref.number ? { detail: searchText('correctedDetail', { number: ref.number }) } : {}),
      };
    case 'recurring_run':
      return { kind: 'created', title: searchText('recurringRun') };
  }
}

export function itemOf(activity: Activity): TimelineItem {
  const shown = describe(activity);
  const actor: TimelineItem['actor'] =
    activity.actor.kind === 'user' ? { type: 'user' } : { type: 'system' };
  return {
    id: activity.id,
    kind: shown.kind,
    title: shown.title,
    ...(shown.detail ? { detail: shown.detail } : {}),
    actor,
    // The timeline wants local wall-clock time without zone.
    at: localTime(activity.occurredAt),
  };
}

function localTime(instant: string): string {
  const date = new Date(instant);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export type ActivityTimelineProps = {
  entityType: ActivityEntityType;
  entityId: string;
  /** Shown when nothing happened yet. */
  empty: { title: string; description: string };
};

export function ActivityTimeline({ entityType, entityId, empty }: ActivityTimelineProps) {
  const client = useApiClient();
  const [all, setAll] = useState(false);
  const query = useQuery(
    activityOptions(client, entityType, entityId, all ? WHOLE_TIMELINE : FIRST_PAGE),
  );
  if (query.isPending) return <Skeleton width="70%" />;
  if (query.isError) {
    return <EmptyState size="inline" kind="error" title={searchText('timelineLoadError')} />;
  }
  const { items, total } = query.data;
  if (items.length === 0) {
    return (
      <EmptyState
        size="inline"
        kind="first-run"
        title={empty.title}
        description={empty.description}
      />
    );
  }
  const hidden = total - items.length;
  return (
    <Timeline
      aria-label={searchText('timelineLabel')}
      density="compact"
      items={items.map(itemOf)}
      {...(hidden > 0
        ? {
            more: {
              count: hidden,
              onShow: () => {
                setAll(true);
              },
            },
          }
        : {})}
    />
  );
}
