// A finalized invoice (SCR-23): the sheet exactly as it was finalized – built from the stored
// values with `documentSnapshotOfInvoice`, nothing is calculated again (R-RE-04) – and the facts
// beside it. The invoice cannot be changed here: it is cancelled or corrected by a document of
// its own (R-KOR-01), whose links stand beside the sheet (R-KOR-07). A draft has
// no detail page; it goes to its editor, a correction to its own page.
import type { Invoice } from '@billjack/contracts';
import { documentSnapshotOfInvoice } from '@billjack/domain';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { Ban, Copy, Download, ExternalLink, FilePen, Send } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { isApiError, useApiClient, useCan } from '../../api/index.ts';
import { AllocationCard } from '../allocation/public.ts';
import {
  CancelDialog,
  CorrectionLinks,
  correctionText,
  useStartCorrection,
} from '../credit-notes/public.ts';
import {
  Amount,
  Banner,
  Button,
  Card,
  DetailPage,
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
  daysBetween,
  formatDate,
  toast,
  type KeyValueItem,
} from '../../ui/index.ts';
import { editorContextOptions, invoiceOptions, pdfPath, useDuplicateInvoice } from './api.ts';
import { DeliveryLog, SendDocumentDialog } from '../delivery/public.ts';
import { EInvoiceCard } from './components/EInvoiceCard.tsx';
import { InvoiceDunningCard } from '../dunning/public.ts';
import { ActivityTimeline } from '../search/public.ts';
import { today } from './dates.ts';
import { invoiceText } from './invoices.messages.ts';
import { badgeOf } from './status.ts';

const PLACE_DETAIL = {
  DE: 'placeDetailDE',
  EU_B2B: 'placeDetailEU',
  NON_EU_B2B: 'placeDetailNonEU',
} as const;

function fileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${String(Math.max(1, Math.round(bytes / 1024)))} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`;
}

function factsOf(invoice: Invoice, overdue: boolean): KeyValueItem[] {
  const late = overdue && invoice.dueDate !== null ? daysBetween(invoice.dueDate, today()) : 0;
  const items: KeyValueItem[] = [
    {
      label: invoiceText('factRecipient'),
      value:
        invoice.contactId !== null ? (
          <Link
            to="/contacts/$contactId"
            params={{ contactId: invoice.contactId }}
            className="text-link"
          >
            {invoice.recipient?.name}
          </Link>
        ) : (
          invoice.recipient?.name
        ),
      ...(invoice.recipient?.number ? { sub: `Kundennr. ${invoice.recipient.number}` } : {}),
    },
    {
      label: invoiceText('factAmount'),
      value: <Amount value={invoice.grossCents} weight="semibold" />,
    },
    { label: invoiceText('factOpen'), value: <Amount value={invoice.openCents} /> },
    {
      label: invoiceText('factDue'),
      value: invoice.dueDate === null ? null : formatDate(invoice.dueDate),
      ...(late > 0 ? { sub: invoiceText('factDueIn', { count: late }) } : {}),
    },
    {
      label: invoiceText('factPlace'),
      value: invoiceText(PLACE_DETAIL[invoice.placeOfSupply]),
    },
  ];
  if (invoice.subject) items.push({ label: invoiceText('factSubject'), value: invoice.subject });
  if (invoice.reference)
    items.push({ label: invoiceText('factReference'), value: invoice.reference });
  if (invoice.finalizedAt) {
    items.push({
      label: invoiceText('factFinalized'),
      value: formatDate(invoice.finalizedAt.slice(0, 10)),
      locked: true,
    });
  }
  if (invoice.pdf) {
    items.push({
      label: invoiceText('factFile'),
      value: invoice.pdf.name,
      sub: `${fileSize(invoice.pdf.sizeBytes)} · ${invoiceText('factChecksum', {
        sum: invoice.pdf.sha256.slice(0, 12),
      })}`,
    });
  }
  return items;
}

export function InvoiceDetailPage() {
  const params: Record<string, unknown> = useParams({ strict: false });
  const invoiceId = typeof params['invoiceId'] === 'string' ? params['invoiceId'] : '';
  const client = useApiClient();
  const navigate = useNavigate();
  const canWrite = useCan('write');
  const query = useQuery(invoiceOptions(client, invoiceId));
  const context = useQuery(editorContextOptions(client));
  const duplicate = useDuplicateInvoice(invoiceId);
  const startCorrection = useStartCorrection();
  const [cancelling, setCancelling] = useState(false);
  const [sending, setSending] = useState(false);
  const queryClient = useQueryClient();
  const invoice = query.data;

  useEffect(() => {
    if (invoice?.kind === 'correction') {
      void navigate({
        to: '/corrections/$correctionId',
        params: { correctionId: invoiceId },
        replace: true,
      });
    } else if (invoice && invoice.finalizedAt === null) {
      void navigate({
        to: '/invoices/$invoiceId/edit',
        params: { invoiceId },
        replace: true,
      });
    }
  }, [invoice, invoiceId, navigate]);

  const snapshot = useMemo(() => (invoice ? documentSnapshotOfInvoice(invoice) : null), [invoice]);

  if (query.isPending) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true">
        <Skeleton width="40%" />
        <Skeleton width="70%" />
        <Skeleton width="55%" />
      </div>
    );
  }
  if (query.isError) {
    const missing = isApiError(query.error) && query.error.status === 404;
    return (
      <EmptyState
        kind="error"
        title={missing ? invoiceText('notFoundTitle') : invoiceText('detailLoadErrorTitle')}
        description={missing ? invoiceText('notFoundText') : invoiceText('errorText')}
        actions={
          missing ? (
            <Button variant="secondary" asChild>
              <Link to="/invoices">{invoiceText('backToList')}</Link>
            </Button>
          ) : (
            <Button
              variant="secondary"
              onClick={() => {
                void query.refetch();
              }}
            >
              {invoiceText('retry')}
            </Button>
          )
        }
      />
    );
  }
  if (snapshot === null) return null;

  const number = snapshot.number ?? '';
  const overdue = query.data.isOverdue;
  const badge = badgeOf({ status: query.data.status, isOverdue: overdue });
  const finalizedOn = query.data.finalizedAt ? formatDate(query.data.finalizedAt.slice(0, 10)) : '';

  const runDuplicate = async () => {
    try {
      const copy = await duplicate.mutateAsync();
      toast({ tone: 'positive', title: invoiceText('duplicated') });
      await navigate({ to: '/invoices/$invoiceId/edit', params: { invoiceId: copy.id } });
    } catch {
      toast({ tone: 'critical', title: invoiceText('duplicateFailed') });
    }
  };

  const runCorrection = async () => {
    try {
      const draft = await startCorrection.mutateAsync(invoiceId);
      await navigate({ to: '/corrections/$correctionId', params: { correctionId: draft.id } });
    } catch (error) {
      toast({
        tone: 'critical',
        title:
          isApiError(error) && error.code === 'CORRECTION_LEGACY_CANCEL_ONLY'
            ? correctionText('correctLegacyCancelOnly')
            : correctionText('correctFailed'),
      });
    }
  };
  // R-KOR-07: a cancelled invoice is neither cancelled nor corrected again.
  const correctable =
    canWrite && query.data.kind === 'invoice' && query.data.status !== 'cancelled';
  // R-RE-10: a finalized invoice leaves only through the send dialog (preview before sending).
  const sendable = correctable && query.data.finalizedAt !== null;
  const entity = { type: 'invoice', id: invoiceId } as const;

  return (
    <>
      <DetailPage
        banner={
          query.data.status === 'cancelled' ? (
            <Banner variant="box" tone="locked" title={invoiceText('cancelledBanner')} />
          ) : undefined
        }
        header={
          <PageHeader
            context={
              <PageHeaderCrumbs
                items={[
                  {
                    label: invoiceText('detailBack'),
                    asChild: true as const,
                    children: <Link to="/invoices" />,
                  },
                  { label: number },
                ]}
              />
            }
            title={number}
            status={
              <>
                <StatusBadge status={badge} />
                <LockMark
                  variant="document"
                  meta={invoiceText('lockMeta', { date: finalizedOn })}
                />
              </>
            }
            subtitle={[query.data.recipient?.name, query.data.subject].filter(Boolean).join(' · ')}
            aside={
              <PageHeaderAside
                actions={
                  <>
                    {correctable ? (
                      <>
                        <Button
                          variant="secondary"
                          icon={Ban}
                          onClick={() => {
                            setCancelling(true);
                          }}
                        >
                          {correctionText('cancel')}
                        </Button>
                        <Button
                          variant="secondary"
                          icon={FilePen}
                          loading={startCorrection.isPending}
                          onClick={() => {
                            void runCorrection();
                          }}
                        >
                          {correctionText('correct')}
                        </Button>
                      </>
                    ) : null}
                    {canWrite ? (
                      <Button
                        variant="secondary"
                        icon={Copy}
                        loading={duplicate.isPending}
                        onClick={() => {
                          void runDuplicate();
                        }}
                      >
                        {invoiceText('duplicate')}
                      </Button>
                    ) : null}
                    <Button variant="secondary" icon={ExternalLink} asChild>
                      <a href={pdfPath(client, invoiceId, false)} target="_blank" rel="noopener">
                        {invoiceText('pdfOpen')}
                      </a>
                    </Button>
                    <Button variant={sendable ? 'secondary' : 'primary'} icon={Download} asChild>
                      <a href={pdfPath(client, invoiceId, true)} download>
                        {invoiceText('pdfDownload')}
                      </a>
                    </Button>
                    {sendable ? (
                      <Button
                        variant="primary"
                        icon={Send}
                        onClick={() => {
                          setSending(true);
                        }}
                      >
                        {invoiceText('send')}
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
            label={invoiceText('detailViewerLabel', { number })}
            {...(query.data.pdf ? { fileName: query.data.pdf.name } : {})}
          >
            {context.data ? (
              // CONTRACT-GAP: no route delivers the logo file, so `logoUrl` stays unset.
              <InvoiceDocument document={snapshot} layout={context.data.layout} />
            ) : null}
          </DocumentViewer>
        }
        secondary={
          <div className="flex flex-col gap-4">
            <Card title={invoiceText('factsTitle')}>
              <Card.Section>
                <KeyValueList
                  aria-label={`${invoiceText('factsTitle')} ${number}`}
                  items={factsOf(query.data, overdue)}
                />
              </Card.Section>
            </Card>
            <AllocationCard
              owner={{ invoiceId }}
              openCents={query.data.openCents}
              number={query.data.number}
            />
            <CorrectionLinks invoiceId={invoiceId} />
            {query.data.kind === 'invoice' && query.data.finalizedAt !== null ? (
              <InvoiceDunningCard
                invoiceId={invoiceId}
                contactId={query.data.contactId}
                number={query.data.number}
                openCents={query.data.openCents}
                overdue={
                  overdue &&
                  (query.data.status === 'open' || query.data.status === 'partially_paid')
                }
              />
            ) : null}
            {query.data.kind === 'invoice' && query.data.finalizedAt !== null ? (
              <EInvoiceCard invoiceId={invoiceId} />
            ) : null}
            <Card title={invoiceText('timelineTitle')}>
              <Card.Section>
                <ActivityTimeline
                  entityType="invoice"
                  entityId={invoiceId}
                  empty={{
                    title: invoiceText('timelineEmptyTitle'),
                    description: invoiceText('timelineEmptyText'),
                  }}
                />
              </Card.Section>
            </Card>
            <Card title={invoiceText('deliveryTitle')}>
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
          void queryClient.invalidateQueries({
            queryKey: invoiceOptions(client, invoiceId).queryKey,
          });
        }}
      />
      {cancelling ? (
        <CancelDialog
          invoice={query.data}
          onClose={() => {
            setCancelling(false);
          }}
          onCancelled={(storno) => {
            setCancelling(false);
            toast({
              tone: 'positive',
              title: correctionText('cancelled', { number: storno.number ?? '' }),
            });
          }}
        />
      ) : null}
    </>
  );
}
