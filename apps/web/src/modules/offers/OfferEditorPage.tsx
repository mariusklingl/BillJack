// The editor of an offer draft: the sections of the invoice editor (recipient, texts, items,
// footer) – imported, not copied – plus offer date and last valid day; the sheet beside it is the
// invoice sheet as an offer. Saved with one button ("lieber ein Klick mehr"); finalizing checks
// first and names what is missing.
import type { InvoiceContactDefaults, Offer, OfferCheck, PlaceOfSupply } from '@billjack/contracts';
import { buildDocumentSnapshot, calculateInvoice, type InvoiceCalculation } from '@billjack/domain';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useBlocker, useNavigate, useParams } from '@tanstack/react-router';
import { FileText, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isApiError, useApiClient, useCan } from '../../api/index.ts';
import {
  Badge,
  Banner,
  Button,
  DateInput,
  Dialog,
  DialogContent,
  DialogFooter,
  DocumentViewer,
  EditorPage,
  EmptyState,
  FormField,
  Input,
  InvoiceDocument,
  PageHeader,
  PageHeaderAside,
  PageHeaderCrumbs,
  PageHeaderNote,
  Skeleton,
  toast,
} from '../../ui/index.ts';
import { ContactSheet } from '../contacts/public.ts';
import {
  FooterSection,
  ItemsSection,
  RecipientSection,
  TextsSection,
  editorContextOptions,
  fetchContactDefaults,
  type InvoiceFormState,
} from '../invoices/public.ts';
import { useUnitsQuery } from '../settings/public.ts';
import {
  fetchOfferCheck,
  offerOptions,
  offerPdfPath,
  OfferFinalizeRefused,
  useDiscardOffer,
  useFinalizeOffer,
  useSaveOffer,
} from './api.ts';
import { findingText } from './check-messages.ts';
import { formOfOffer, offerContentOf, type OfferForm } from './editor-state.ts';
import { offerText } from './offers.messages.ts';

/** `/offers/$offerId/edit` */
export function OfferEditorPage() {
  const params: Record<string, unknown> = useParams({ strict: false });
  const offerId = typeof params['offerId'] === 'string' ? params['offerId'] : '';
  const client = useApiClient();
  const navigate = useNavigate();
  const query = useQuery({ ...offerOptions(client, offerId), staleTime: 0 });
  const context = useQuery(editorContextOptions(client));

  useEffect(() => {
    if (query.data?.finalizedAt) {
      void navigate({ to: '/offers/$offerId', params: { offerId }, replace: true });
    }
  }, [query.data?.finalizedAt, offerId, navigate]);

  if (query.isPending || context.isPending) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true">
        <Skeleton width="40%" />
        <Skeleton width="70%" />
      </div>
    );
  }
  if (query.isError || context.isError) {
    const error = query.error ?? context.error;
    const missing = isApiError(error) && error.status === 404;
    return (
      <EmptyState
        kind="error"
        title={missing ? offerText('notFoundTitle') : offerText('loadFailedTitle')}
        description={missing ? offerText('notFoundText') : offerText('errorText')}
        actions={
          <Button variant="secondary" asChild>
            <Link to="/offers">{offerText('backToList')}</Link>
          </Button>
        }
      />
    );
  }
  if (query.data.finalizedAt !== null) return null;
  return (
    <EditorForm
      key={`${query.data.id}:${String(query.data.revision)}`}
      offer={query.data}
      issuer={context.data.issuer}
      layout={context.data.layout}
      taxMode={context.data.taxMode}
    />
  );
}

type FormProps = {
  offer: Offer;
  issuer: Parameters<typeof buildDocumentSnapshot>[0]['issuer'];
  layout: Parameters<typeof InvoiceDocument>[0]['layout'];
  taxMode: 'small_business' | 'standard' | null;
};

function EditorForm({ offer, issuer, layout, taxMode }: FormProps) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const canWrite = useCan('write');
  const disabled = !canWrite;
  const initial = useMemo(() => formOfOffer(offer), [offer]);
  const [form, setForm] = useState<OfferForm>(initial);
  const [problem, setProblem] = useState<'failed' | 'stale' | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [creatingContact, setCreatingContact] = useState<string | null>(null);
  const [suggestedPlace, setSuggestedPlace] = useState<PlaceOfSupply | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const allowLeave = useRef(false);
  const save = useSaveOffer(offer.id);
  const discard = useDiscardOffer(offer.id);
  const units = useUnitsQuery();

  const patchInvoice = (change: Partial<InvoiceFormState>) => {
    setForm((current) => ({ ...current, invoice: { ...current.invoice, ...change } }));
  };

  const { content, errors } = useMemo(() => offerContentOf(form), [form]);
  const shownErrors = submitted ? errors : {};
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);

  const contactId = form.invoice.contactId;
  const defaults = useQuery({
    queryKey: ['offers', 'contact-defaults', contactId],
    queryFn: () => fetchContactDefaults(client, contactId ?? ''),
    enabled: contactId !== null,
    staleTime: 60_000,
  });

  const previewMode = taxMode === 'standard' ? null : (taxMode ?? 'small_business');
  const calculation = useMemo<InvoiceCalculation>(
    () => calculateInvoice(content.items, content.totalDiscount, previewMode),
    [content.items, content.totalDiscount, previewMode],
  );
  const snapshot = useMemo(
    () =>
      buildDocumentSnapshot({
        number: null,
        content: {
          recipient: content.recipient,
          placeOfSupply: content.placeOfSupply,
          invoiceDate: content.offerDate,
          serviceDate: null,
          servicePeriodStart: null,
          servicePeriodEnd: null,
          paymentTermDays: null,
          reference: content.reference,
          subject: content.subject,
          headerText: content.headerText,
          footerText: content.footerText,
          items: content.items,
          totalDiscount: content.totalDiscount,
        },
        issuer,
        taxMode: previewMode,
        greeting: defaults.data?.greeting ?? null,
      }),
    [content, issuer, previewMode, defaults.data?.greeting],
  );

  const blocker = useBlocker({
    shouldBlockFn: () => dirty && !allowLeave.current && canWrite,
    enableBeforeUnload: () => dirty && canWrite,
    withResolver: true,
  });

  const applyDefaults = (id: string, data: InvoiceContactDefaults) => {
    patchInvoice({ contactId: id, recipient: data.recipient, placeOfSupply: data.placeOfSupply });
    setSuggestedPlace(data.placeOfSupply);
    queryClient.setQueryData(['offers', 'contact-defaults', id], data);
  };
  const pickContact = (id: string) => {
    if (id === contactId) return;
    void queryClient
      .fetchQuery({
        queryKey: ['offers', 'contact-defaults', id],
        queryFn: () => fetchContactDefaults(client, id),
        staleTime: 0,
      })
      .then((data) => {
        applyDefaults(id, data);
      })
      .catch(() => {
        toast({ tone: 'critical', title: offerText('decideFailed') });
      });
  };

  /** Saves what is typed; `true` when the server has it. The form starts anew with the answer. */
  const runSave = async (): Promise<Offer | null> => {
    setSubmitted(true);
    setProblem(null);
    if (Object.keys(errors).length > 0) {
      setProblem('failed');
      return null;
    }
    try {
      const saved = await save.mutateAsync({ revision: offer.revision, content });
      allowLeave.current = true;
      return saved;
    } catch (error) {
      setProblem(isApiError(error) && error.code === 'OFFER_DRAFT_STALE' ? 'stale' : 'failed');
      return null;
    }
  };

  const runDiscard = async () => {
    try {
      await discard.mutateAsync();
      toast({ tone: 'positive', title: offerText('discarded') });
      allowLeave.current = true;
      await navigate({ to: '/offers' });
    } catch {
      toast({ tone: 'critical', title: offerText('discardFailed') });
    }
  };

  const errorOf = (path: string) => {
    const message = shownErrors[path];
    return message ? { error: message } : {};
  };

  return (
    <>
      <EditorPage
        narrowNotice={
          <EmptyState
            kind="error"
            title={offerText('narrowTitle')}
            description={offerText('narrowText')}
            actions={
              <Button variant="secondary" asChild>
                <Link to="/offers">{offerText('backToList')}</Link>
              </Button>
            }
          />
        }
        header={
          <div className="flex flex-col gap-4">
            {problem === 'stale' ? (
              <Banner
                variant="box"
                tone="critical"
                title={offerText('saveStale')}
                action={
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      allowLeave.current = true;
                      void queryClient.invalidateQueries({
                        queryKey: offerOptions(client, offer.id).queryKey,
                      });
                    }}
                  >
                    {offerText('reload')}
                  </Button>
                }
              />
            ) : null}
            {problem === 'failed' ? (
              <Banner variant="box" tone="critical" title={offerText('saveFailed')} />
            ) : null}
            <PageHeader
              context={
                <PageHeaderCrumbs
                  items={[
                    {
                      label: offerText('listTitle'),
                      asChild: true as const,
                      children: <Link to="/offers" />,
                    },
                    { label: offerText('crumbDraft') },
                  ]}
                />
              }
              title={offerText('editorTitle')}
              status={
                <>
                  <Badge tone="neutral">{offerText('statusDraft')}</Badge>
                  {offer.version > 1 ? (
                    <Badge tone="neutral">
                      {offerText('versionShort', { version: offer.version })}
                    </Badge>
                  ) : null}
                  {dirty ? <Badge tone="warning">{offerText('unsavedHint')}</Badge> : null}
                </>
              }
              {...(disabled
                ? { note: <PageHeaderNote tone="role">{offerText('readOnlyNote')}</PageHeaderNote> }
                : {})}
              aside={
                <PageHeaderAside
                  actions={
                    <>
                      {disabled ? null : (
                        <Button
                          variant="secondary"
                          icon={Trash2}
                          onClick={() => {
                            setDiscarding(true);
                          }}
                        >
                          {offerText('discard')}
                        </Button>
                      )}
                      <Button variant="secondary" icon={FileText} asChild>
                        <a
                          href={offerPdfPath(client, offer.id, false)}
                          target="_blank"
                          rel="noopener"
                        >
                          {offerText('previewPdf')}
                        </a>
                      </Button>
                      {disabled ? null : (
                        <>
                          <Button
                            variant="secondary"
                            loading={save.isPending}
                            onClick={() => {
                              void runSave().then((saved) => {
                                if (saved) toast({ tone: 'positive', title: offerText('saved') });
                              });
                            }}
                          >
                            {offerText('save')}
                          </Button>
                          <Button
                            variant="primary"
                            onClick={() => {
                              if (dirty) {
                                void runSave().then((saved) => {
                                  if (saved) setFinalizing(true);
                                });
                              } else {
                                setFinalizing(true);
                              }
                            }}
                          >
                            {offerText('finalize')}
                          </Button>
                        </>
                      )}
                    </>
                  }
                />
              }
            />
          </div>
        }
        form={
          <div className="flex flex-col gap-10">
            <RecipientSection
              contactId={contactId}
              recipient={form.invoice.recipient}
              placeOfSupply={form.invoice.placeOfSupply}
              suggestedPlace={suggestedPlace ?? defaults.data?.placeOfSupply ?? null}
              disabled={disabled}
              onPickContact={pickContact}
              onCreateContact={(text) => {
                setCreatingContact(text);
              }}
              onRecipientChange={(recipient) => {
                patchInvoice({ recipient });
              }}
              onPlaceChange={(placeOfSupply) => {
                patchInvoice({ placeOfSupply });
              }}
            />

            <section aria-labelledby="offer-data" className="flex flex-col gap-4">
              <h2 id="offer-data" className="text-section m-0">
                {offerText('sectionData')}
              </h2>
              <div className="grid grid-cols-1 gap-4 narrow:grid-cols-2">
                <FormField label={offerText('fieldOfferDate')} required data-field="offerDate">
                  <DateInput
                    value={form.invoice.invoiceDate}
                    disabled={disabled}
                    onValueChange={(invoiceDate) => {
                      patchInvoice({ invoiceDate });
                    }}
                  />
                </FormField>
                <FormField
                  label={offerText('fieldValidUntil')}
                  hint={offerText('fieldValidUntilHint')}
                  required
                  data-field="validUntil"
                >
                  <DateInput
                    value={form.validUntil}
                    disabled={disabled}
                    onValueChange={(validUntil) => {
                      setForm((current) => ({ ...current, validUntil }));
                    }}
                  />
                </FormField>
              </div>
              <FormField
                label={offerText('fieldReference')}
                data-field="reference"
                {...errorOf('reference')}
              >
                <Input
                  value={form.invoice.reference}
                  disabled={disabled}
                  maxLength={100}
                  onChange={(event) => {
                    patchInvoice({ reference: event.target.value });
                  }}
                />
              </FormField>
            </section>

            <TextsSection form={form.invoice} disabled={disabled} onChange={patchInvoice} />
            <ItemsSection
              items={form.invoice.items}
              totalDiscount={form.invoice.totalDiscount}
              calculation={calculation}
              errors={shownErrors}
              units={units.data?.items.map((unit) => unit.label)}
              smallBusinessNotice={issuer.smallBusinessNotice || null}
              disabled={disabled}
              onItemsChange={(items) => {
                patchInvoice({ items });
              }}
              onTotalDiscountChange={(totalDiscount) => {
                patchInvoice({ totalDiscount });
              }}
            />
            <FooterSection form={form.invoice} disabled={disabled} onChange={patchInvoice} />
          </div>
        }
        preview={
          <DocumentViewer kind="live" label={offerText('previewLabel')}>
            <InvoiceDocument
              document={snapshot}
              layout={layout}
              variant="offer"
              validUntil={form.validUntil}
            />
          </DocumentViewer>
        }
      />

      {finalizing ? (
        <FinalizeOfferDialog
          offerId={offer.id}
          onClose={() => {
            setFinalizing(false);
          }}
          onFinalized={(final) => {
            allowLeave.current = true;
            toast({
              tone: 'positive',
              title: offerText('finalized', { number: final.number ?? '' }),
            });
            void navigate({ to: '/offers/$offerId', params: { offerId: final.id }, replace: true });
          }}
        />
      ) : null}

      <Dialog open={discarding} onOpenChange={setDiscarding}>
        <DialogContent
          busy={discard.isPending}
          tone="critical"
          title={offerText('discardTitle')}
          description={offerText('discardText')}
          footer={
            <DialogFooter
              tone="critical"
              confirm={{
                label: offerText('discardConfirm'),
                loading: discard.isPending,
                onClick: () => {
                  void runDiscard();
                },
              }}
            />
          }
        />
      </Dialog>

      <Dialog
        variant="form"
        open={blocker.status === 'blocked'}
        onOpenChange={(open) => {
          if (!open) blocker.reset?.();
        }}
      >
        <DialogContent
          title={offerText('leaveTitle')}
          description={offerText('leaveText')}
          footer={
            <DialogFooter
              tone="critical"
              cancelLabel={offerText('leaveStay')}
              confirm={{
                label: offerText('leaveGo'),
                onClick: () => {
                  blocker.proceed?.();
                },
              }}
            />
          }
        />
      </Dialog>

      {creatingContact !== null ? (
        <ContactSheet
          initialName={creatingContact}
          onClose={() => {
            setCreatingContact(null);
          }}
          onSaved={(contact) => {
            setCreatingContact(null);
            pickContact(contact.id);
          }}
        />
      ) : null}
    </>
  );
}

type FinalizeProps = {
  offerId: string;
  onClose: () => void;
  onFinalized: (offer: Offer) => void;
};

/** Checks the stored draft, lists what is missing, or asks before the number is given. */
function FinalizeOfferDialog({ offerId, onClose, onFinalized }: FinalizeProps) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const finalize = useFinalizeOffer(offerId);
  const [refused, setRefused] = useState<readonly OfferCheck['findings'][number][] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const check = useQuery({
    queryKey: ['offers', 'check', offerId],
    queryFn: () => fetchOfferCheck(client, offerId),
    staleTime: 0,
    gcTime: 0,
  });
  const findings = refused ?? check.data?.findings ?? [];

  const run = async () => {
    setFailed(null);
    const current = queryClient.getQueryData(offerOptions(client, offerId).queryKey);
    try {
      const final = await finalize.mutateAsync(current?.revision ?? 0);
      onFinalized(final);
    } catch (error) {
      if (error instanceof OfferFinalizeRefused) {
        setRefused(error.findings);
        return;
      }
      setFailed(
        isApiError(error) && error.code === 'OFFER_PDF_FAILED'
          ? offerText('finalizePdfFailed')
          : offerText('finalizeFailed'),
      );
    }
  };

  const ready = check.isSuccess && findings.length === 0;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        busy={finalize.isPending}
        title={offerText('finalizeTitle')}
        description={
          check.isPending
            ? offerText('finalizeChecking')
            : ready
              ? offerText('finalizeText', { number: check.data.numberPreview })
              : offerText('finalizeMissing')
        }
        footer={
          <DialogFooter
            cancelLabel={offerText('cancel')}
            confirm={{
              label: offerText('finalizeConfirm'),
              loading: finalize.isPending,
              disabled: !ready,
              onClick: () => {
                if (ready) void run();
              },
            }}
          />
        }
      >
        {check.isError ? (
          <Banner variant="inline" tone="critical" title={offerText('finalizeFailed')} />
        ) : null}
        {findings.length > 0 ? (
          <ul aria-label={offerText('finalizeMissing')} className="m-0 flex flex-col gap-1 ps-5">
            {findings.map((finding, index) => (
              <li key={`${finding.code}-${finding.path ?? ''}-${String(index)}`}>
                {findingText(finding)}
              </li>
            ))}
          </ul>
        ) : null}
        {failed ? <Banner variant="inline" tone="critical" title={failed} /> : null}
      </DialogContent>
    </Dialog>
  );
}
