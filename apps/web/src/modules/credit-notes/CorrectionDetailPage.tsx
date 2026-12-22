// SCR-29 / SCR-25: one correction. Finalized, it shows its sheet from the stored values and the
// facts beside it (the corrected invoice, the reason, the refund still owed). A draft opens the
// editor: the items of the invoice to tick, quantity and price that may only go down, a reason,
// and the effect on the invoice before anything is written (R-KOR-04, R-KOR-05).
import type { CorrectionSource, Invoice } from '@billjack/contracts';
import { documentSnapshotOfInvoice } from '@billjack/domain';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { Download, ExternalLink, Lock, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';

import { isApiError, useApiClient, useCan } from '../../api/index.ts';
import {
  Amount,
  Banner,
  Button,
  Card,
  Checkbox,
  DateInput,
  DetailPage,
  Dialog,
  DialogContent,
  DialogFooter,
  DocumentViewer,
  EmptyState,
  FormField,
  Input,
  InvoiceDocument,
  KeyValueList,
  LockMark,
  MoneyInput,
  PageHeader,
  PageHeaderAside,
  PageHeaderCrumbs,
  Skeleton,
  StatusBadge,
  formatDate,
  formatMoney,
  toast,
  type KeyValueItem,
} from '../../ui/index.ts';
import {
  CORRECTIONS_KEY,
  checkCorrection,
  correctionOptions,
  correctionSourceOptions,
  layoutOptions,
  pdfPath,
  refusalOf,
  saveCorrection,
  useDiscardCorrection,
  useFinalizeCorrection,
  type Refusal,
} from './api.ts';
import { ActivityTimeline } from '../search/public.ts';
import { RefusalBanner } from './CancelDialog.tsx';
import { correctionText } from './corrections.messages.ts';
import {
  contentOf,
  formOf,
  parseQuantity,
  previewOf,
  quantityText,
  type CorrectionForm,
} from './editor-state.ts';
import { correctionBadge } from './status.ts';

const kindLabel = (correction: Invoice) =>
  correctionText(
    correction.correction?.kind === 'cancellation' ? 'kindCancellation' : 'kindPartial',
  );

export function CorrectionDetailPage() {
  const params: Record<string, unknown> = useParams({ strict: false });
  const id = typeof params['correctionId'] === 'string' ? params['correctionId'] : '';
  const client = useApiClient();
  const query = useQuery(correctionOptions(client, id));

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
        title={missing ? correctionText('notFoundTitle') : correctionText('loadErrorTitle')}
        description={missing ? correctionText('notFoundText') : correctionText('errorText')}
        actions={
          <Button variant="secondary" asChild>
            <Link to="/corrections">{correctionText('backToList')}</Link>
          </Button>
        }
      />
    );
  }
  return query.data.finalizedAt === null ? (
    <CorrectionEditor correction={query.data} />
  ) : (
    <FinalizedCorrection correction={query.data} />
  );
}

function crumbs(label: string) {
  return (
    <PageHeaderCrumbs
      items={[
        {
          label: correctionText('detailBack'),
          asChild: true as const,
          children: <Link to="/corrections" />,
        },
        { label },
      ]}
    />
  );
}

function invoiceLink(correction: Invoice) {
  const origin = correction.correction;
  if (!origin) return null;
  return (
    <Link to="/invoices/$invoiceId" params={{ invoiceId: origin.invoiceId }} className="text-link">
      {origin.invoiceNumber}
    </Link>
  );
}

// ── finalized ───────────────────────────────────────────────────────────────────────────────

function FinalizedCorrection({ correction }: { correction: Invoice }) {
  const client = useApiClient();
  const layout = useQuery(layoutOptions(client));
  const snapshot = useMemo(() => documentSnapshotOfInvoice(correction), [correction]);
  const number = correction.number ?? '';
  const badge = correctionBadge(correction.status);
  const finalizedOn = correction.finalizedAt ? formatDate(correction.finalizedAt.slice(0, 10)) : '';
  const facts: KeyValueItem[] = [
    {
      label: correctionText('factInvoice'),
      value: invoiceLink(correction),
      ...(correction.correction ? { sub: formatDate(correction.correction.invoiceDate) } : {}),
    },
    { label: correctionText('factKind'), value: kindLabel(correction) },
    { label: correctionText('factReason'), value: correction.correction?.reason },
    {
      label: correctionText('factCredited'),
      value: <Amount value={correction.grossCents} weight="semibold" />,
    },
    { label: correctionText('factRefund'), value: <Amount value={-correction.openCents} /> },
    { label: correctionText('factFinalized'), value: finalizedOn, locked: true },
  ];
  return (
    <DetailPage
      header={
        <PageHeader
          context={crumbs(number)}
          title={number}
          status={
            <>
              <StatusBadge status={badge.status}>{badge.label}</StatusBadge>
              <LockMark
                variant="document"
                meta={correctionText('lockMeta', { date: finalizedOn })}
              />
            </>
          }
          subtitle={[kindLabel(correction), correction.recipient?.name].filter(Boolean).join(' · ')}
          aside={
            <PageHeaderAside
              actions={
                <>
                  <Button variant="secondary" icon={ExternalLink} asChild>
                    <a href={pdfPath(client, correction.id, false)} target="_blank" rel="noopener">
                      {correctionText('pdfOpen')}
                    </a>
                  </Button>
                  <Button variant="primary" icon={Download} asChild>
                    <a href={pdfPath(client, correction.id, true)} download>
                      {correctionText('pdfDownload')}
                    </a>
                  </Button>
                </>
              }
            />
          }
        />
      }
      primary={
        <DocumentViewer
          kind="live"
          label={correctionText('detailViewerLabel', { number })}
          {...(correction.pdf ? { fileName: correction.pdf.name } : {})}
        >
          {snapshot && layout.data ? (
            <InvoiceDocument document={snapshot} layout={layout.data} />
          ) : null}
        </DocumentViewer>
      }
      secondary={
        <>
          <Card title={correctionText('factsTitle')}>
            <Card.Section>
              <KeyValueList aria-label={correctionText('factsTitle')} items={facts} />
            </Card.Section>
          </Card>
          <Card title={correctionText('timelineTitle')}>
            <Card.Section>
              <ActivityTimeline
                entityType="invoice"
                entityId={correction.id}
                empty={{
                  title: correctionText('timelineEmptyTitle'),
                  description: correctionText('timelineEmptyText'),
                }}
              />
            </Card.Section>
          </Card>
        </>
      }
    />
  );
}

// ── draft ───────────────────────────────────────────────────────────────────────────────────

function CorrectionEditor({ correction }: { correction: Invoice }) {
  const client = useApiClient();
  const invoiceId = correction.correction?.invoiceId ?? '';
  const source = useQuery({
    ...correctionSourceOptions(client, invoiceId),
    enabled: invoiceId !== '',
  });
  if (source.isPending) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true">
        <Skeleton width="40%" />
        <Skeleton width="70%" />
      </div>
    );
  }
  if (source.isError) {
    return (
      <EmptyState
        kind="error"
        title={correctionText('loadErrorTitle')}
        description={correctionText('errorText')}
        actions={
          <Button
            variant="secondary"
            onClick={() => {
              void source.refetch();
            }}
          >
            {correctionText('retry')}
          </Button>
        }
      />
    );
  }
  return <EditorForm correction={correction} source={source.data} />;
}

function EditorForm({ correction, source }: { correction: Invoice; source: CorrectionSource }) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const canWrite = useCan('write');
  const discard = useDiscardCorrection(correction.id);
  const finalize = useFinalizeCorrection(correction.id);
  const [form, setForm] = useState<CorrectionForm>(() => formOf(correction, source));
  const [revision, setRevision] = useState(correction.revision);
  const [saving, setSaving] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [discarding, setDiscarding] = useState(false);

  const content = useMemo(() => contentOf(form, correction), [form, correction]);
  const preview = useMemo(() => previewOf(source, content), [source, content]);
  const reasonMissing = form.reason.trim() === '';
  const readonly = !canWrite;

  const setRow = (position: number, patch: Partial<CorrectionForm['rows'][number]>) => {
    setForm((current) => ({
      ...current,
      rows: current.rows.map((row) => (row.position === position ? { ...row, ...patch } : row)),
    }));
  };

  /** Saves the form; answers the stored correction or `null` (the reason is on screen). */
  const save = async (): Promise<Invoice | null> => {
    setSaving(true);
    setRefusal(null);
    try {
      const saved = await saveCorrection(client, correction.id, revision, content);
      setRevision(saved.revision);
      queryClient.setQueryData([...CORRECTIONS_KEY, 'detail', correction.id], saved);
      return saved;
    } catch (error) {
      const refused = refusalOf(error);
      setRefusal(refused.kind === 'other' ? null : refused);
      if (refused.kind === 'other')
        toast({ tone: 'critical', title: correctionText('saveFailed') });
      return null;
    } finally {
      setSaving(false);
    }
  };

  const [numberPreview, setNumberPreview] = useState<string | null>(null);

  /** Saves, asks the server for the check and opens the confirmation when nothing blocks. */
  const prepare = async () => {
    setSubmitted(true);
    if (reasonMissing) return;
    const saved = await save();
    if (!saved) return;
    try {
      const check = await checkCorrection(client, correction.id);
      if (!check.ready) {
        setRefusal({ kind: 'findings', findings: check.findings });
        return;
      }
      setNumberPreview(check.numberPreview);
      setConfirming(true);
    } catch {
      toast({ tone: 'critical', title: correctionText('finalizeFailed') });
    }
  };

  const confirm = async () => {
    try {
      const final = await finalize.mutateAsync(revision);
      setConfirming(false);
      toast({
        tone: 'positive',
        title: correctionText('finalized', { number: final.number ?? '' }),
      });
    } catch (error) {
      setConfirming(false);
      setRefusal(refusalOf(error));
    }
  };

  const runDiscard = async () => {
    try {
      await discard.mutateAsync();
      toast({ tone: 'positive', title: correctionText('discarded') });
      await navigate({ to: '/invoices/$invoiceId', params: { invoiceId: source.invoiceId } });
    } catch {
      setDiscarding(false);
      toast({ tone: 'critical', title: correctionText('discardFailed') });
    }
  };

  const title = correctionText('editorTitle', { number: source.number });
  const credited = preview.calculation?.creditedCents ?? 0;

  return (
    <>
      <DetailPage
        header={
          <PageHeader
            context={crumbs(correctionText('draftNumber'))}
            title={title}
            status={<StatusBadge status="draft" />}
            subtitle={correctionText('editorLead')}
            aside={
              <PageHeaderAside
                actions={
                  <>
                    <Button variant="secondary" icon={ExternalLink} asChild>
                      <a
                        href={pdfPath(client, correction.id, false)}
                        target="_blank"
                        rel="noopener"
                      >
                        {correctionText('preview')}
                      </a>
                    </Button>
                    {canWrite ? (
                      <>
                        <Button
                          variant="secondary"
                          icon={Trash2}
                          onClick={() => {
                            setDiscarding(true);
                          }}
                        >
                          {correctionText('discard')}
                        </Button>
                        <Button
                          variant="secondary"
                          loading={saving && !confirming}
                          onClick={() => {
                            void save().then((saved) => {
                              if (saved)
                                toast({ tone: 'positive', title: correctionText('saved') });
                            });
                          }}
                        >
                          {correctionText('save')}
                        </Button>
                        <Button
                          variant="primary"
                          icon={Lock}
                          loading={finalize.isPending}
                          onClick={() => {
                            void prepare();
                          }}
                        >
                          {correctionText('finalize')}
                        </Button>
                      </>
                    ) : null}
                  </>
                }
              />
            }
          />
        }
        banner={refusal ? <RefusalBanner refusal={refusal} /> : undefined}
        primary={
          <Card title={correctionText('itemsTitle')}>
            <Card.Section>
              <ul
                aria-label={correctionText('itemsLabel')}
                className="m-0 flex list-none flex-col gap-4 p-0"
              >
                {source.items.map((item) => {
                  const row = form.rows.find((candidate) => candidate.position === item.position);
                  if (!row) return null;
                  const quantityMilli = parseQuantity(row.quantity);
                  return (
                    <li key={item.position} className="flex flex-col gap-2">
                      <Checkbox
                        label={correctionText('itemInclude', { name: item.name })}
                        description={
                          item.correctable
                            ? [
                                correctionText('itemOriginal', {
                                  quantity: `${quantityText(item.quantityMilli)}${item.unit ? ` ${item.unit}` : ''}`,
                                  price: formatMoney(item.unitPriceCents),
                                }),
                                item.creditedAmountCents > 0
                                  ? correctionText('itemCreditedBefore', {
                                      amount: formatMoney(item.creditedAmountCents),
                                    })
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')
                            : correctionText('itemNotCorrectable')
                        }
                        checked={row.include}
                        disabled={readonly || !item.correctable}
                        onCheckedChange={(include) => {
                          setRow(item.position, { include });
                        }}
                      />
                      {row.include ? (
                        <div className="flex flex-wrap gap-3 pl-6">
                          <FormField
                            label={correctionText('itemQuantity')}
                            error={
                              quantityMilli === null ? correctionText('quantityInvalid') : undefined
                            }
                          >
                            <Input
                              size="sm"
                              inputMode="decimal"
                              value={row.quantity}
                              disabled={readonly}
                              onChange={(event) => {
                                setRow(item.position, { quantity: event.target.value });
                              }}
                            />
                          </FormField>
                          <FormField label={correctionText('itemPrice')}>
                            <MoneyInput
                              size="sm"
                              value={row.unitPriceCents}
                              disabled={readonly}
                              onValueChange={(cents) => {
                                setRow(item.position, { unitPriceCents: cents });
                              }}
                            />
                          </FormField>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </Card.Section>
          </Card>
        }
        secondary={
          <div className="flex flex-col gap-4">
            <Card title={correctionText('factsTitle')}>
              <Card.Section>
                <div className="flex flex-col gap-4">
                  <FormField
                    label={correctionText('reasonLabel')}
                    hint={correctionText('reasonHint')}
                    error={
                      submitted && reasonMissing ? correctionText('reasonRequired') : undefined
                    }
                  >
                    <Input
                      multiline
                      rows={2}
                      maxLength={500}
                      value={form.reason}
                      disabled={readonly}
                      onChange={(event) => {
                        setForm((current) => ({ ...current, reason: event.target.value }));
                      }}
                    />
                  </FormField>
                  <FormField label={correctionText('dateLabel')}>
                    <DateInput
                      value={form.invoiceDate}
                      disabled={readonly}
                      onValueChange={(invoiceDate) => {
                        setForm((current) => ({ ...current, invoiceDate }));
                      }}
                    />
                  </FormField>
                  <KeyValueList
                    aria-label={correctionText('factInvoice')}
                    items={[
                      {
                        label: correctionText('factInvoice'),
                        value: invoiceLink(correction),
                        sub: formatDate(source.invoiceDate),
                      },
                    ]}
                  />
                </div>
              </Card.Section>
            </Card>
            <Card title={correctionText('effectTitle')}>
              <Card.Section>
                <div className="flex flex-col gap-2">
                  <p className="m-0">
                    <span className="text-muted">{correctionText('effectCredited')}: </span>
                    <Amount value={-credited} weight="semibold" />
                  </p>
                  {preview.effect ? (
                    <>
                      <p className="m-0">
                        {correctionText('effectOpen', {
                          before: formatMoney(preview.effect.invoiceOpenBeforeCents),
                          after: formatMoney(preview.effect.invoiceOpenAfterCents),
                        })}
                      </p>
                      {preview.effect.refundDueCents > 0 ? (
                        <p className="m-0 font-semibold">
                          {correctionText('effectRefund', {
                            amount: formatMoney(preview.effect.refundDueCents),
                          })}
                        </p>
                      ) : null}
                      {preview.fullyCredited ? (
                        <p className="m-0 text-muted">{correctionText('effectCancels')}</p>
                      ) : null}
                    </>
                  ) : content.items.length === 0 ? (
                    <p className="m-0 text-muted">{correctionText('effectNone')}</p>
                  ) : (
                    <Banner
                      variant="inline"
                      tone="warning"
                      title={correctionText('totalExceeded', {
                        left: formatMoney(source.correctableCents),
                        asked: formatMoney(credited),
                      })}
                    />
                  )}
                </div>
              </Card.Section>
            </Card>
          </div>
        }
      />
      {confirming ? (
        <Dialog open onOpenChange={(open) => !open && !finalize.isPending && setConfirming(false)}>
          <DialogContent
            busy={finalize.isPending}
            title={correctionText('finalizeTitle')}
            description={correctionText('finalizeText', { number: numberPreview ?? '' })}
            footer={
              <DialogFooter
                confirm={{
                  label: correctionText('finalize'),
                  loading: finalize.isPending,
                  onClick: () => {
                    void confirm();
                  },
                }}
              />
            }
          >
            {preview.effect ? (
              <p className="m-0">
                {correctionText('effectOpen', {
                  before: formatMoney(preview.effect.invoiceOpenBeforeCents),
                  after: formatMoney(preview.effect.invoiceOpenAfterCents),
                })}
              </p>
            ) : null}
          </DialogContent>
        </Dialog>
      ) : null}
      {discarding ? (
        <Dialog open onOpenChange={(open) => !open && !discard.isPending && setDiscarding(false)}>
          <DialogContent
            busy={discard.isPending}
            tone="critical"
            title={correctionText('discardTitle')}
            description={correctionText('discardText')}
            footer={
              <DialogFooter
                tone="critical"
                confirm={{
                  label: correctionText('discard'),
                  loading: discard.isPending,
                  onClick: () => {
                    void runDiscard();
                  },
                }}
              />
            }
          />
        </Dialog>
      ) : null}
    </>
  );
}
