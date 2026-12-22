// The dunning of one invoice, beside its sheet: the letters so far (level, day, total, sent or not,
// PDF) and – for an overdue open invoice – "Mahnen". Letters are frozen; an unsent one can be sent.
import type { DunningNotice } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { Mail, Send } from 'lucide-react';
import { useApiClient, useCan } from '../../api/index.ts';
import { Amount, Button, Card, formatDate } from '../../ui/index.ts';
import { noticePdfPath, noticesOptions } from './api.ts';
import { dunningText } from './dunning.messages.ts';
import { DunningFlow, useDunningFlow } from './DunningFlow.tsx';

export type InvoiceDunningCardProps = {
  readonly invoiceId: string;
  readonly number: string | null;
  readonly openCents: number;
  /** The customer of the invoice (R-MAHN-01: the flat fee only for businesses). */
  readonly contactId?: string | null;
  /** Open (or partly paid) and past its due date. */
  readonly overdue: boolean;
};

function NoticeRow({
  notice,
  canWrite,
  onSend,
}: {
  notice: DunningNotice;
  canWrite: boolean;
  onSend: () => void;
}) {
  const client = useApiClient();
  return (
    <li className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-semibold">{notice.levelName}</span>
        <Amount value={notice.totalCents} />
      </div>
      <div className="text-meta text-muted flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>{formatDate(notice.noticeDate)}</span>
        <span>
          {notice.sentAt
            ? dunningText('sentOn', { date: formatDate(notice.sentAt.slice(0, 10)) })
            : dunningText('notSent')}
        </span>
        <a
          className="text-link"
          href={noticePdfPath(client, notice.id)}
          target="_blank"
          rel="noopener"
        >
          {dunningText('openPdf')}
        </a>
        {canWrite && notice.sentAt === null ? (
          <Button
            variant="quiet"
            size="sm"
            icon={Send}
            aria-label={`${dunningText('send')}: ${notice.levelName}`}
            onClick={onSend}
          >
            {dunningText('send')}
          </Button>
        ) : null}
      </div>
    </li>
  );
}

export function InvoiceDunningCard({
  invoiceId,
  contactId = null,
  number,
  openCents,
  overdue,
}: InvoiceDunningCardProps) {
  const client = useApiClient();
  const canWrite = useCan('write');
  const notices = useQuery(noticesOptions(client, invoiceId));
  const flow = useDunningFlow();
  const items = notices.data?.items ?? [];
  if (!overdue && items.length === 0) return null;
  return (
    <>
      <Card
        title={dunningText('cardTitle')}
        {...(canWrite && overdue && number !== null
          ? {
              footer: (
                <Button
                  variant="secondary"
                  size="sm"
                  icon={Mail}
                  onClick={() => {
                    flow.create({ invoiceId, number, openCents, contactId, level: null });
                  }}
                >
                  {dunningText('createButton')}
                </Button>
              ),
            }
          : {})}
      >
        <Card.Section>
          {items.length === 0 ? (
            <p className="text-meta text-muted m-0">{dunningText('cardEmpty')}</p>
          ) : (
            <ul
              aria-label={dunningText('cardListLabel')}
              className="m-0 flex list-none flex-col gap-3 p-0"
            >
              {items.map((notice) => (
                <NoticeRow
                  key={notice.id}
                  notice={notice}
                  canWrite={canWrite}
                  onSend={() => {
                    flow.send(notice.id);
                  }}
                />
              ))}
            </ul>
          )}
        </Card.Section>
      </Card>
      <DunningFlow flow={flow} />
    </>
  );
}
