// MAIL-04: every mail of a document, newest first – recipients, subject, attachment, status, the
// reason of a failure, and "Erneut senden" (a new message; the old one stays as it was).
// Read-only members see the log but no button (hiding is convenience; the API decides).
import type { MailEntity, MailMessage, MailMessageStatus } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { CircleCheck, CircleX, Clock, RotateCcw } from 'lucide-react';
import { isApiError, useApiClient, useCan } from '../../api/index.ts';
import { apiErrorNotice } from '../../forms/index.ts';
import {
  Badge,
  Banner,
  Button,
  EmptyState,
  Skeleton,
  SkeletonStatus,
  toast,
  type BadgeTone,
} from '../../ui/index.ts';
import { messagesOptions, useResendMessage } from './api.ts';
import { deliveryText, mailFailureText } from './delivery.messages.ts';
import { fileSize, formatInstant } from './file-size.ts';

export type DeliveryLogProps = {
  entity: MailEntity;
};

const STATUS = {
  queued: { tone: 'accent', icon: Clock, text: 'statusQueued' },
  sent: { tone: 'positive', icon: CircleCheck, text: 'statusSent' },
  failed: { tone: 'critical', icon: CircleX, text: 'statusFailed' },
} as const satisfies Record<
  MailMessageStatus,
  { tone: BadgeTone; icon: typeof Clock; text: string }
>;

export function DeliveryLog({ entity }: DeliveryLogProps) {
  const client = useApiClient();
  const query = useQuery(messagesOptions(client, entity));
  const canSend = useCan('write');

  if (query.isPending) {
    return (
      <div aria-busy="true" className="flex flex-col gap-3">
        <SkeletonStatus>{deliveryText('logLoading')}</SkeletonStatus>
        <Skeleton width="60%" />
        <Skeleton width="40%" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <Banner
        variant="inline"
        tone="critical"
        title={deliveryText('logFailed')}
        action={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void query.refetch();
            }}
          >
            {deliveryText('retry')}
          </Button>
        }
      />
    );
  }
  if (query.data.items.length === 0) {
    return (
      <EmptyState
        size="inline"
        kind="first-run"
        title={deliveryText('logEmpty')}
        description={deliveryText('logEmptyText')}
      />
    );
  }
  return (
    <ol aria-label={deliveryText('logTitle')} className="m-0 flex list-none flex-col gap-4 p-0">
      {query.data.items.map((message) => (
        <MessageEntry key={message.id} entity={entity} message={message} canSend={canSend} />
      ))}
    </ol>
  );
}

function when(message: MailMessage): string {
  if (message.status === 'sent' && message.sentAt) {
    return deliveryText('sentAt', { date: formatInstant(message.sentAt) });
  }
  if (message.status === 'failed' && message.failedAt) {
    return deliveryText('failedAt', { date: formatInstant(message.failedAt) });
  }
  return deliveryText('queuedAt', { date: formatInstant(message.createdAt) });
}

function MessageEntry({
  entity,
  message,
  canSend,
}: {
  entity: MailEntity;
  message: MailMessage;
  canSend: boolean;
}) {
  const resend = useResendMessage(entity);
  const status = STATUS[message.status];
  const meta = [
    when(message),
    message.createdByName ? deliveryText('by', { name: message.createdByName }) : null,
    message.attempts > 1 ? deliveryText('attempts', { count: message.attempts }) : null,
    message.resendOfId ? deliveryText('resendOf') : null,
  ].filter((part): part is string => part !== null);

  return (
    <li className="flex flex-col gap-1 border-b-hairline border-line pb-4 last:border-b-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={status.tone} icon={status.icon}>
          {deliveryText(status.text)}
        </Badge>
        <span className="text-body-strong min-w-0 break-words">{message.subject}</span>
      </div>
      <p className="text-meta m-0 text-muted">{meta.join(' · ')}</p>
      <p className="text-meta m-0 break-all">
        {deliveryText('toLine', { list: message.to.join(', ') })}
        {message.cc.length > 0
          ? ` · ${deliveryText('ccLine', { list: message.cc.join(', ') })}`
          : ''}
        {message.bcc.length > 0
          ? ` · ${deliveryText('bccLine', { list: message.bcc.join(', ') })}`
          : ''}
      </p>
      <p className="text-meta m-0 text-muted">
        {deliveryText('attachmentLine', {
          name: message.attachment.name,
          size: fileSize(message.attachment.sizeBytes),
        })}
        {message.archive === 'stored' ? ` · ${deliveryText('archiveStored')}` : ''}
        {message.archive === 'failed' ? ` · ${deliveryText('archiveFailed')}` : ''}
      </p>
      {message.status === 'queued' && message.nextAttemptAt ? (
        <p className="text-meta m-0 text-muted">
          {deliveryText('nextAttempt', { date: formatInstant(message.nextAttemptAt) })}
        </p>
      ) : null}
      {message.failure ? (
        <Banner
          variant="inline"
          tone={message.status === 'failed' ? 'critical' : 'warning'}
          title={mailFailureText(message.failure.kind)}
        >
          {message.failure.detail
            ? deliveryText('serverAnswer', { detail: message.failure.detail })
            : undefined}
        </Banner>
      ) : null}
      {canSend && message.status !== 'queued' ? (
        <div>
          <Button
            variant="secondary"
            size="sm"
            icon={RotateCcw}
            loading={resend.isPending}
            aria-label={deliveryText('resendLabel', { subject: message.subject })}
            onClick={() => {
              resend.mutate(message.id, {
                onSuccess: () => {
                  toast({ tone: 'positive', title: deliveryText('resent') });
                },
                onError: (error) => {
                  const notice = apiErrorNotice(error);
                  const pending = isApiError(error) && error.code === 'MAIL_MESSAGE_PENDING';
                  toast({
                    tone: 'critical',
                    title: notice.title,
                    description: pending ? deliveryText('errorPending') : notice.text,
                  });
                },
              });
            }}
          >
            {deliveryText('resend')}
          </Button>
        </div>
      ) : null}
    </li>
  );
}
