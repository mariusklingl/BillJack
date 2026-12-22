// A finalized offer: the sheet as it was finalized (from the stored values), the facts beside it,
// the delivery log, and what can happen next – send (only through the send dialog, after a look at
// the mail), mark as accepted or rejected, a new version, or "In Rechnung umwandeln" for an
// accepted offer. A draft has no detail page; it goes to its editor.
import type { Offer } from '@billjack/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { Check, CopyPlus, Download, ExternalLink, FileOutput, Send, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { isApiError, useApiClient, useCan } from '../../api/index.ts';
import {
  Amount,
  Button,
  Card,
  DetailPage,
  Dialog,
  DialogContent,
  DialogFooter,
  DocumentViewer,
  EmptyState,
  InvoiceDocument,
  KeyValueList,
  LockMark,
  PageHeader,
  PageHeaderAside,
  PageHeaderCrumbs,
  Skeleton,
  StatusBadge,
  formatDate,
  toast,
  type KeyValueItem,
} from '../../ui/index.ts';
import { DeliveryLog, SendDocumentDialog } from '../delivery/public.ts';
import { editorContextOptions } from '../invoices/public.ts';
import {
  offerOptions,
  offerPdfPath,
  useConvertOffer,
  useDecideOffer,
  useReviseOffer,
} from './api.ts';
import { documentSnapshotOfOffer } from './document.ts';
import { offerText } from './offers.messages.ts';
import { offerBadge } from './status.ts';

type Asking = 'accept' | 'reject' | 'convert' | null;

function factsOf(offer: Offer): KeyValueItem[] {
  const items: KeyValueItem[] = [
    {
      label: offerText('factRecipient'),
      value:
        offer.contactId !== null ? (
          <Link
            to="/contacts/$contactId"
            params={{ contactId: offer.contactId }}
            className="text-link"
          >
            {offer.recipient?.name}
          </Link>
        ) : (
          offer.recipient?.name
        ),
    },
    {
      label: offerText('factAmount'),
      value: <Amount value={offer.grossCents} weight="semibold" />,
    },
    {
      label: offerText('factOfferDate'),
      value: offer.offerDate ? formatDate(offer.offerDate) : null,
    },
    {
      label: offerText('factValidUntil'),
      value: offer.validUntil ? formatDate(offer.validUntil) : null,
      ...(offer.isExpired ? { sub: offerText('factExpired') } : {}),
    },
  ];
  if (offer.subject) items.push({ label: offerText('factSubject'), value: offer.subject });
  if (offer.version > 1 || offer.previousOfferId) {
    items.push({
      label: offerText('factVersion'),
      value: String(offer.version),
      ...(offer.previousOfferId
        ? {
            sub: (
              <Link
                to="/offers/$offerId"
                params={{ offerId: offer.previousOfferId }}
                className="text-link"
              >
                {offerText('factPrevious')}
              </Link>
            ),
          }
        : {}),
    });
  }
  if (offer.supersededById) {
    items.push({
      label: offerText('factNext'),
      value: (
        <Link
          to="/offers/$offerId"
          params={{ offerId: offer.supersededById }}
          className="text-link"
        >
          {offerText('factOpenOffer')}
        </Link>
      ),
    });
  }
  items.push({
    label: offerText('factSent'),
    value: offer.sentAt ? formatDate(offer.sentAt.slice(0, 10)) : offerText('factNotSent'),
  });
  if (offer.decidedAt) {
    items.push({
      label: offerText('factDecided'),
      value: formatDate(offer.decidedAt.slice(0, 10)),
    });
  }
  if (offer.invoiceId) {
    items.push({
      label: offerText('factInvoice'),
      value: (
        <Link
          to="/invoices/$invoiceId"
          params={{ invoiceId: offer.invoiceId }}
          className="text-link"
        >
          {offerText('factInvoiceDraft')}
        </Link>
      ),
    });
  }
  return items;
}

export function OfferDetailPage() {
  const params: Record<string, unknown> = useParams({ strict: false });
  const offerId = typeof params['offerId'] === 'string' ? params['offerId'] : '';
  const client = useApiClient();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canWrite = useCan('write');
  const query = useQuery(offerOptions(client, offerId));
  const context = useQuery(editorContextOptions(client));
  const decide = useDecideOffer(offerId);
  const revise = useReviseOffer(offerId);
  const convert = useConvertOffer(offerId);
  const [asking, setAsking] = useState<Asking>(null);
  const [sending, setSending] = useState(false);
  const offer = query.data;

  useEffect(() => {
    if (offer && offer.finalizedAt === null) {
      void navigate({ to: '/offers/$offerId/edit', params: { offerId }, replace: true });
    }
  }, [offer, offerId, navigate]);

  const snapshot = useMemo(() => (offer ? documentSnapshotOfOffer(offer) : null), [offer]);

  if (query.isPending) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true">
        <Skeleton width="40%" />
        <Skeleton width="70%" />
      </div>
    );
  }
  if (query.isError) {
    const missing = isApiError(query.error) && query.error.status === 404;
    return (
      <EmptyState
        kind="error"
        title={missing ? offerText('notFoundTitle') : offerText('detailLoadErrorTitle')}
        description={missing ? offerText('notFoundText') : offerText('errorText')}
        actions={
          <Button variant="secondary" asChild>
            <Link to="/offers">{offerText('backToList')}</Link>
          </Button>
        }
      />
    );
  }
  if (snapshot === null) return null;

  const current = query.data;
  const number = current.number ?? '';
  const badge = offerBadge(current);
  const finalizedOn = current.finalizedAt ? formatDate(current.finalizedAt.slice(0, 10)) : '';
  const open = current.status === 'open';
  const revisable = canWrite && (current.status === 'open' || current.status === 'rejected');
  const convertible = canWrite && current.status === 'accepted';
  const sendable = canWrite && current.status !== 'superseded';
  const entity = { type: 'offer', id: offerId } as const;

  const runDecision = async (decision: 'accept' | 'reject') => {
    try {
      await decide.mutateAsync(decision);
      setAsking(null);
      toast({ tone: 'positive', title: offerText('decided') });
    } catch {
      toast({ tone: 'critical', title: offerText('decideFailed') });
    }
  };
  const runRevise = async () => {
    try {
      const draft = await revise.mutateAsync();
      await navigate({ to: '/offers/$offerId/edit', params: { offerId: draft.id } });
    } catch {
      toast({ tone: 'critical', title: offerText('reviseFailed') });
    }
  };
  const runConvert = async () => {
    try {
      const result = await convert.mutateAsync();
      setAsking(null);
      toast({
        tone: 'positive',
        title: result.created ? offerText('converted') : offerText('convertedExisting'),
      });
      await navigate({ to: '/invoices/$invoiceId/edit', params: { invoiceId: result.invoiceId } });
    } catch {
      toast({ tone: 'critical', title: offerText('convertFailed') });
    }
  };

  const dialog =
    asking === 'accept'
      ? {
          title: offerText('acceptTitle'),
          text: offerText('acceptText'),
          label: offerText('accept'),
        }
      : asking === 'reject'
        ? {
            title: offerText('rejectTitle'),
            text: offerText('rejectText'),
            label: offerText('reject'),
          }
        : asking === 'convert'
          ? {
              title: offerText('convertTitle'),
              text: offerText('convertText'),
              label: offerText('convertConfirm'),
            }
          : null;

  return (
    <>
      <DetailPage
        header={
          <PageHeader
            context={
              <PageHeaderCrumbs
                items={[
                  {
                    label: offerText('detailBack'),
                    asChild: true as const,
                    children: <Link to="/offers" />,
                  },
                  { label: number },
                ]}
              />
            }
            title={number}
            status={
              <>
                <StatusBadge status={badge.status}>{badge.text}</StatusBadge>
                <LockMark variant="document" meta={offerText('lockMeta', { date: finalizedOn })} />
              </>
            }
            subtitle={[current.recipient?.name, current.subject].filter(Boolean).join(' · ')}
            aside={
              <PageHeaderAside
                actions={
                  <>
                    {canWrite && open ? (
                      <>
                        <Button
                          variant="secondary"
                          icon={X}
                          onClick={() => {
                            setAsking('reject');
                          }}
                        >
                          {offerText('reject')}
                        </Button>
                        <Button
                          variant="secondary"
                          icon={Check}
                          onClick={() => {
                            setAsking('accept');
                          }}
                        >
                          {offerText('accept')}
                        </Button>
                      </>
                    ) : null}
                    {revisable ? (
                      <Button
                        variant="secondary"
                        icon={CopyPlus}
                        loading={revise.isPending}
                        onClick={() => {
                          void runRevise();
                        }}
                      >
                        {offerText('revise')}
                      </Button>
                    ) : null}
                    <Button variant="secondary" icon={ExternalLink} asChild>
                      <a href={offerPdfPath(client, offerId, false)} target="_blank" rel="noopener">
                        {offerText('pdfOpen')}
                      </a>
                    </Button>
                    <Button variant="secondary" icon={Download} asChild>
                      <a href={offerPdfPath(client, offerId, true)} download>
                        {offerText('pdfDownload')}
                      </a>
                    </Button>
                    {convertible ? (
                      <Button
                        variant="primary"
                        icon={FileOutput}
                        onClick={() => {
                          setAsking('convert');
                        }}
                      >
                        {offerText('convert')}
                      </Button>
                    ) : sendable ? (
                      <Button
                        variant="primary"
                        icon={Send}
                        onClick={() => {
                          setSending(true);
                        }}
                      >
                        {offerText('send')}
                      </Button>
                    ) : null}
                  </>
                }
              />
            }
          />
        }
        primary={
          <DocumentViewer
            kind="live"
            label={offerText('detailViewerLabel', { number })}
            {...(current.pdf ? { fileName: current.pdf.name } : {})}
          >
            {context.data ? (
              <InvoiceDocument
                document={snapshot}
                layout={context.data.layout}
                variant="offer"
                validUntil={current.validUntil}
              />
            ) : null}
          </DocumentViewer>
        }
        secondary={
          <div className="flex flex-col gap-4">
            <Card title={offerText('factsTitle')}>
              <Card.Section>
                <KeyValueList
                  aria-label={`${offerText('factsTitle')} ${number}`}
                  items={factsOf(current)}
                />
                <p className="text-meta text-muted m-0 mt-3">{offerText('noEuerNote')}</p>
              </Card.Section>
            </Card>
            <Card title={offerText('deliveryTitle')}>
              <Card.Section>
                <DeliveryLog entity={entity} />
              </Card.Section>
            </Card>
          </div>
        }
      />
      <SendDocumentDialog
        entity={entity}
        open={sending}
        onOpenChange={setSending}
        onSent={() => {
          void queryClient.invalidateQueries({ queryKey: offerOptions(client, offerId).queryKey });
        }}
      />
      <Dialog
        open={dialog !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setAsking(null);
        }}
      >
        {dialog ? (
          <DialogContent
            busy={decide.isPending || convert.isPending}
            title={dialog.title}
            description={dialog.text}
            footer={
              <DialogFooter
                cancelLabel={offerText('cancel')}
                confirm={{
                  label: dialog.label,
                  loading: decide.isPending || convert.isPending,
                  onClick: () => {
                    if (asking === 'convert') void runConvert();
                    else if (asking) void runDecision(asking);
                  },
                }}
              />
            }
          />
        ) : null}
      </Dialog>
    </>
  );
}
