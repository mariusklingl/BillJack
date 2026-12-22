// The editor of a draft (SCR-21): the form left, the sheet as the customer gets it right.
// Everything typed is saved by itself a moment later, one request at a time (INV-09). The sheet
// is built from the form with `buildDocumentSnapshot` of `@billjack/domain` – the same function
// the server uses when finalizing – so what the preview shows is what the PDF will show (INV-08).
import type {
  DocumentRecipient,
  Invoice,
  InvoiceContactDefaults,
  InvoiceEditorContext,
  PlaceOfSupply,
} from '@billjack/contracts';
import {
  buildDocumentSnapshot,
  calculateInvoice,
  footerWithConsumerNotice,
  type InvoiceCalculation,
} from '@billjack/domain';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useBlocker, useNavigate, useParams } from '@tanstack/react-router';
import { Copy, Eye, EyeOff, FileText, MoreHorizontal, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isApiError, useApiClient, useCan } from '../../api/index.ts';
import {
  Badge,
  Banner,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DocumentViewer,
  EditorPage,
  EmptyState,
  IconButton,
  InvoiceDocument,
  KeyboardBar,
  Menu,
  PageHeader,
  PageHeaderAside,
  PageHeaderCrumbs,
  PageHeaderNote,
  PageHeaderSaveState,
  Skeleton,
  toast,
} from '../../ui/index.ts';
import { ContactSheet } from '../contacts/public.ts';
import { useUnitsQuery } from '../settings/public.ts';
import {
  contactNameOptions,
  editorContextOptions,
  fetchContactDefaults,
  invoiceOptions,
  pdfPath,
  useDiscardDraft,
  useDuplicateInvoice,
} from './api.ts';
import { requirementText } from './check-messages.ts';
import { DataSection } from './components/DataSection.tsx';
import { FinalizeDialog } from './components/FinalizeDialog.tsx';
import { ItemsSection } from './components/ItemsSection.tsx';
import { RecipientSection } from './components/RecipientSection.tsx';
import { FooterSection, TextsSection } from './components/TextsSection.tsx';
import { contentOf, formOfInvoice, type FormState } from './editor-state.ts';
import { invoiceText } from './invoices.messages.ts';
import { useDraftSync } from './use-draft-sync.ts';

const AUTOSAVE_DELAY_MS = 800;

/** Paths of the contract that have no field of their own: the nearest one that has. */
const FIELD_ALIASES: Readonly<Record<string, string>> = {
  serviceDate: 'servicePeriodStart',
  servicePeriodStart: 'serviceDate',
  servicePeriodEnd: 'serviceDate',
  'recipient.name': 'recipient',
  'recipient.addressLines': 'recipient',
  'recipient.country': 'recipient',
  'recipient.vatId': 'recipient.vatId',
};

/** Takes the focus to the field a finding belongs to: `items.2.name` → the items, `recipient.x` → the address. */
export function focusField(path: string | null): void {
  const candidates: string[] = [];
  const parts = (path ?? '').split('.');
  for (let length = parts.length; length > 0; length -= 1) {
    const prefix = parts.slice(0, length).join('.');
    candidates.push(prefix);
    const alias = FIELD_ALIASES[prefix];
    if (alias) candidates.push(alias);
  }
  for (const candidate of candidates) {
    const element = document.querySelector<HTMLElement>(`[data-field="${candidate}"]`);
    if (!element) continue;
    element.scrollIntoView({ block: 'center' });
    const target = element.matches('input, textarea, button, select, [tabindex]')
      ? element
      : element.querySelector<HTMLElement>('input, textarea, button, select, [tabindex]');
    target?.focus();
    return;
  }
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 5000);
    return () => {
      window.clearInterval(timer);
    };
  }, [active]);
  return now;
}

function agoText(savedAt: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - savedAt) / 1000));
  if (seconds < 5) return invoiceText('agoNow');
  if (seconds < 60) return invoiceText('agoSeconds', { count: seconds });
  return invoiceText('agoMinutes', { count: Math.floor(seconds / 60) });
}

/** The tax mode the sheet is built with: the regime of today; without one the sheet shows the small-business notice. */
const previewTaxMode = (mode: InvoiceEditorContext['taxMode']) =>
  mode === 'standard' ? null : (mode ?? 'small_business');

export type InvoiceEditorPageProps = {
  /** Test seam: how long after the last change the draft is saved. */
  autosaveDelayMs?: number;
};

export function InvoiceEditorPage({ autosaveDelayMs = AUTOSAVE_DELAY_MS }: InvoiceEditorPageProps) {
  const params: Record<string, unknown> = useParams({ strict: false });
  const invoiceId = typeof params['invoiceId'] === 'string' ? params['invoiceId'] : '';
  const client = useApiClient();
  const navigate = useNavigate();
  const [reload, setReload] = useState(0);
  const query = useQuery({ ...invoiceOptions(client, invoiceId), staleTime: 0 });
  const context = useQuery(editorContextOptions(client));

  useEffect(() => {
    if (query.data?.finalizedAt) {
      void navigate({ to: '/invoices/$invoiceId', params: { invoiceId }, replace: true });
    }
  }, [query.data?.finalizedAt, invoiceId, navigate]);

  if (query.isPending || context.isPending) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true">
        <Skeleton width="40%" />
        <Skeleton width="70%" />
        <Skeleton width="55%" />
      </div>
    );
  }
  if (query.isError || context.isError) {
    const error = query.error ?? context.error;
    const missing = isApiError(error) && error.status === 404;
    return (
      <EmptyState
        kind="error"
        title={missing ? invoiceText('notFoundTitle') : invoiceText('loadFailedTitle')}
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
                void context.refetch();
              }}
            >
              {invoiceText('retry')}
            </Button>
          )
        }
      />
    );
  }
  if (query.data.finalizedAt !== null) return null;

  return (
    <EditorBody
      // A new read starts a new form: after "Neu laden" the draft of the server replaces what was typed.
      key={`${invoiceId}:${String(reload)}:${String(query.data.revision)}`}
      invoice={query.data}
      context={context.data}
      autosaveDelayMs={autosaveDelayMs}
      onReload={() => {
        void query.refetch().then(() => {
          setReload((count) => count + 1);
        });
      }}
    />
  );
}

type BodyProps = {
  invoice: Invoice;
  context: InvoiceEditorContext;
  autosaveDelayMs: number;
  onReload: () => void;
};

function EditorBody({ invoice, context, autosaveDelayMs, onReload }: BodyProps) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const canWrite = useCan('write');
  const disabled = !canWrite;

  const [form, setForm] = useState<FormState>(() => formOfInvoice(invoice));
  const [unreadable, setUnreadable] = useState<Readonly<Record<string, boolean>>>({});
  const [preview, setPreview] = useState(true);
  const [finalizing, setFinalizing] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [creatingContact, setCreatingContact] = useState<string | null>(null);
  const [pendingContact, setPendingContact] = useState<
    (InvoiceContactDefaults & { id: string }) | null
  >(null);
  const [suggestedPlace, setSuggestedPlace] = useState<PlaceOfSupply | null>(null);
  const [pickFailed, setPickFailed] = useState(false);
  const allowLeave = useRef(false);

  const patch = useCallback((change: Partial<FormState>) => {
    setForm((current) => ({ ...current, ...change }));
  }, []);

  const { content, errors } = useMemo(() => contentOf(form), [form]);
  const hasUnreadable = Object.values(unreadable).some(Boolean);
  const leaveForImmutable = useCallback(() => {
    allowLeave.current = true;
    void navigate({
      to: '/invoices/$invoiceId',
      params: { invoiceId: invoice.id },
      replace: true,
    });
  }, [navigate, invoice.id]);

  const sync = useDraftSync({
    invoiceId: invoice.id,
    initial: { revision: invoice.revision, content: contentOf(formOfInvoice(invoice)).content },
    content,
    unreadable: Object.keys(errors).length > 0 || hasUnreadable,
    enabled: canWrite,
    delayMs: autosaveDelayMs,
    onImmutable: leaveForImmutable,
  });

  // The greeting of the contact is not stored on the draft; the sheet and `{{contact.greeting}}` need it.
  const defaults = useQuery({
    queryKey: ['invoices', 'contact-defaults', form.contactId],
    queryFn: () => fetchContactDefaults(client, form.contactId ?? ''),
    enabled: form.contactId !== null,
    staleTime: 60_000,
  });
  const contactName = useQuery({
    ...contactNameOptions(client, form.contactId ?? ''),
    enabled: form.contactId !== null && form.recipient === null,
  });
  const units = useUnitsQuery();

  const taxMode = previewTaxMode(context.taxMode);
  const calculation = useMemo<InvoiceCalculation>(
    () => calculateInvoice(content.items, content.totalDiscount, taxMode),
    [content.items, content.totalDiscount, taxMode],
  );
  const snapshot = useMemo(
    () =>
      buildDocumentSnapshot({
        number: null,
        content,
        issuer: context.issuer,
        taxMode,
        greeting: defaults.data?.greeting ?? null,
      }),
    [content, context.issuer, taxMode, defaults.data?.greeting],
  );

  // What the person changed in the address: the contact switch asks before it overwrites it.
  const recipientEdited =
    form.recipient !== null &&
    defaults.data !== undefined &&
    JSON.stringify(form.recipient) !== JSON.stringify(defaults.data.recipient);

  const applyDefaults = (id: string, data: InvoiceContactDefaults) => {
    const notice = data.consumerNotice;
    setForm((current) => ({
      ...current,
      contactId: id,
      recipient: data.recipient,
      placeOfSupply: data.placeOfSupply,
      paymentTerm: String(data.paymentTermDays),
      // R-MAHN-01: a customer who is no business gets the notice of § 286 Abs. 3 BGB in the
      // footer; picking a business takes the unchanged notice out again. A reworded one stays.
      footerText: notice
        ? (footerWithConsumerNotice(current.footerText, notice.text, notice.applies) ?? '')
        : current.footerText,
    }));
    setSuggestedPlace(data.placeOfSupply);
    queryClient.setQueryData(['invoices', 'contact-defaults', id], data);
  };

  const pickContact = (id: string) => {
    if (id === form.contactId) return;
    setPickFailed(false);
    void queryClient
      .fetchQuery({
        queryKey: ['invoices', 'contact-defaults-fresh', id],
        queryFn: () => fetchContactDefaults(client, id),
        staleTime: 0,
      })
      .then((data) => {
        if (recipientEdited) setPendingContact({ ...data, id });
        else applyDefaults(id, data);
      })
      .catch(() => {
        setPickFailed(true);
      });
  };

  const applyRecipient = (recipient: DocumentRecipient) => {
    patch({ recipient });
  };

  // Leaving with something not yet saved asks first (the draft would lose the last words).
  const blocker = useBlocker({
    shouldBlockFn: () => sync.dirty && !allowLeave.current && canWrite,
    enableBeforeUnload: () => sync.dirty && canWrite,
    withResolver: true,
  });

  const discard = useDiscardDraft(invoice.id);
  const duplicate = useDuplicateInvoice(invoice.id);
  const now = useNow(sync.savedAt !== null);

  const openPdf = async () => {
    if (!(await sync.flush())) return;
    window.open(pdfPath(client, invoice.id, false), '_blank', 'noopener');
  };

  const runDuplicate = async () => {
    if (!(await sync.flush())) {
      toast({ tone: 'critical', title: invoiceText('duplicateFailed') });
      return;
    }
    try {
      const copy = await duplicate.mutateAsync();
      toast({ tone: 'positive', title: invoiceText('duplicated') });
      allowLeave.current = true;
      await navigate({ to: '/invoices/$invoiceId/edit', params: { invoiceId: copy.id } });
    } catch {
      toast({ tone: 'critical', title: invoiceText('duplicateFailed') });
    }
  };

  const runDiscard = async () => {
    try {
      await discard.mutateAsync();
      toast({ tone: 'positive', title: invoiceText('discarded') });
      allowLeave.current = true;
      await navigate({ to: '/invoices' });
    } catch {
      toast({ tone: 'critical', title: invoiceText('discardFailed') });
    }
  };

  useEffect(() => {
    if (disabled) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !finalizing) {
        event.preventDefault();
        setFinalizing(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [disabled, finalizing]);

  const saveState =
    sync.display === 'saved' || sync.display === 'saving' || sync.display === 'error'
      ? sync.display
      : sync.display === 'invalid'
        ? 'saving'
        : 'error';

  const savedText =
    sync.display === 'saved'
      ? sync.savedAt === null
        ? invoiceText('saveNever')
        : invoiceText('saveSaved', { ago: agoText(sync.savedAt, now) })
      : sync.display === 'invalid'
        ? invoiceText('itemsOnlyIfValid')
        : undefined;

  const contactLabel = contactName.data;
  const recipientForSection =
    form.recipient ??
    (form.contactId !== null && contactLabel
      ? {
          name: contactLabel,
          contactPerson: null,
          addressLines: [],
          country: null,
          vatId: null,
          number: null,
        }
      : null);

  return (
    <>
      <EditorPage
        narrowNotice={
          <EmptyState
            kind="error"
            title={invoiceText('narrowTitle')}
            description={invoiceText('narrowText')}
            actions={
              <Button variant="secondary" asChild>
                <Link to="/invoices">{invoiceText('backToList')}</Link>
              </Button>
            }
          />
        }
        header={
          <div className="flex flex-col gap-4">
            {context.companyMissing.length > 0 ? (
              <Banner
                variant="box"
                tone="warning"
                title={invoiceText('companyMissingText', {
                  missing: context.companyMissing.map(requirementText).join(', '),
                })}
                action={
                  <Button size="sm" variant="secondary" asChild>
                    <Link to="/settings/company">{invoiceText('companyMissingAction')}</Link>
                  </Button>
                }
              />
            ) : null}
            {sync.display === 'stale' ? (
              <Banner
                variant="box"
                tone="critical"
                title={invoiceText('staleTitle')}
                action={
                  <Button size="sm" variant="secondary" onClick={onReload}>
                    {invoiceText('staleReload')}
                  </Button>
                }
              />
            ) : null}
            {sync.display === 'error' ? (
              <Banner
                variant="box"
                tone="critical"
                title={
                  sync.problem === 'rejected'
                    ? invoiceText('saveErrorRejected')
                    : invoiceText('saveErrorText')
                }
                action={
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      void sync.flush();
                    }}
                  >
                    {invoiceText('retry')}
                  </Button>
                }
              />
            ) : null}
            <PageHeader
              context={
                <PageHeaderCrumbs
                  items={[
                    {
                      label: invoiceText('listTitle'),
                      asChild: true as const,
                      children: <Link to="/invoices" />,
                    },
                    { label: invoiceText('crumbDraft') },
                  ]}
                />
              }
              title={invoiceText('editorTitle')}
              status={
                <>
                  <Badge tone="neutral">{invoiceText('statusDraft')}</Badge>
                  {disabled ? null : (
                    <PageHeaderSaveState
                      state={saveState}
                      onRetry={() => {
                        void sync.flush();
                      }}
                    >
                      {savedText ??
                        (sync.display === 'saving'
                          ? invoiceText('saveSaving')
                          : invoiceText('saveFailed'))}
                    </PageHeaderSaveState>
                  )}
                </>
              }
              {...(disabled
                ? {
                    note: (
                      <PageHeaderNote tone="role">
                        {invoiceText('readOnlyTitle')} {invoiceText('readOnlyText')}
                      </PageHeaderNote>
                    ),
                  }
                : {})}
              aside={
                <PageHeaderAside
                  actions={
                    <>
                      {disabled ? null : (
                        <Menu
                          align="end"
                          trigger={
                            <IconButton icon={MoreHorizontal} label={invoiceText('moreActions')} />
                          }
                        >
                          <Menu.Item
                            icon={Copy}
                            onSelect={() => {
                              void runDuplicate();
                            }}
                          >
                            {invoiceText('duplicate')}
                          </Menu.Item>
                          <Menu.Separator />
                          <Menu.Item
                            icon={Trash2}
                            onSelect={() => {
                              setDiscarding(true);
                            }}
                          >
                            {invoiceText('discard')}
                          </Menu.Item>
                        </Menu>
                      )}
                      <Button
                        variant="secondary"
                        icon={FileText}
                        onClick={() => {
                          void openPdf();
                        }}
                      >
                        {invoiceText('previewPdf')}
                      </Button>
                      <Button
                        variant="secondary"
                        icon={preview ? EyeOff : Eye}
                        onClick={() => {
                          setPreview((shown) => !shown);
                        }}
                      >
                        {preview ? invoiceText('previewHide') : invoiceText('previewShow')}
                      </Button>
                      {disabled ? null : (
                        <Button
                          variant="primary"
                          shortcut="⌘↵"
                          aria-describedby="invoice-number-note"
                          onClick={() => {
                            setFinalizing(true);
                          }}
                        >
                          {invoiceText('finalize')}
                        </Button>
                      )}
                    </>
                  }
                  {...(disabled
                    ? {}
                    : {
                        note: (
                          <PageHeaderNote id="invoice-number-note">
                            {invoiceText('numberNote', { number: context.numberPreview })}
                          </PageHeaderNote>
                        ),
                      })}
                />
              }
            />
          </div>
        }
        form={
          <div className="flex flex-col gap-10">
            <RecipientSection
              contactId={form.contactId}
              recipient={recipientForSection}
              placeOfSupply={form.placeOfSupply}
              suggestedPlace={suggestedPlace ?? defaults.data?.placeOfSupply ?? null}
              disabled={disabled}
              onPickContact={pickContact}
              onCreateContact={(text) => {
                setCreatingContact(text);
              }}
              onRecipientChange={applyRecipient}
              onPlaceChange={(placeOfSupply) => {
                patch({ placeOfSupply });
              }}
            />
            {pickFailed ? (
              <Banner
                variant="inline"
                tone="critical"
                title={invoiceText('contactDefaultsFailed')}
              />
            ) : null}
            <DataSection
              form={form}
              errors={errors}
              unreadable={unreadable}
              numberPreview={context.numberPreview}
              disabled={disabled}
              onChange={patch}
              onUnreadable={(field, bad) => {
                setUnreadable((current) => ({ ...current, [field]: bad }));
              }}
            />
            <TextsSection form={form} disabled={disabled} onChange={patch} />
            <ItemsSection
              items={form.items}
              totalDiscount={form.totalDiscount}
              calculation={calculation}
              errors={errors}
              units={units.data?.items.map((unit) => unit.label)}
              smallBusinessNotice={context.issuer.smallBusinessNotice || null}
              disabled={disabled}
              onItemsChange={(items) => {
                patch({ items });
              }}
              onTotalDiscountChange={(totalDiscount) => {
                patch({ totalDiscount });
              }}
            />
            <FooterSection form={form} disabled={disabled} onChange={patch} />
          </div>
        }
        footer={
          <KeyboardBar
            variant="footer"
            items={[{ keys: ['⌘', '↵'], label: invoiceText('finalize'), disabled }]}
          />
        }
        preview={
          preview ? (
            <DocumentViewer kind="live" label={invoiceText('previewLabel')}>
              {/* CONTRACT-GAP: no route delivers the logo file, so `logoUrl` stays unset and the sheet shows the company name. */}
              <InvoiceDocument document={snapshot} layout={context.layout} />
            </DocumentViewer>
          ) : null
        }
      />

      {finalizing ? (
        <FinalizeDialog
          invoiceId={invoice.id}
          flush={sync.flush}
          revision={sync.revision}
          onJump={(path) => {
            setFinalizing(false);
            window.setTimeout(() => {
              focusField(path);
            }, 0);
          }}
          onClose={() => {
            setFinalizing(false);
          }}
          onFinalized={(final) => {
            allowLeave.current = true;
            toast({
              tone: 'positive',
              title: invoiceText('finalized', { number: final.number ?? '' }),
            });
            queryClient.setQueryData(invoiceOptions(client, invoice.id).queryKey, final);
            // Not the detail (just set) and not the check: the dialog is still open for a moment,
            // and a check of an invoice that is no longer a draft is refused with 409.
            void queryClient.invalidateQueries({
              queryKey: ['invoices'],
              predicate: (entry) => entry.queryKey[1] !== 'detail' && entry.queryKey[1] !== 'check',
            });
            void navigate({
              to: '/invoices/$invoiceId',
              params: { invoiceId: invoice.id },
              replace: true,
            });
          }}
        />
      ) : null}

      <Dialog open={discarding} onOpenChange={setDiscarding}>
        <DialogContent
          busy={discard.isPending}
          tone="critical"
          title={invoiceText('discardTitle')}
          description={invoiceText('discardText')}
          footer={
            <DialogFooter
              tone="critical"
              confirm={{
                label: invoiceText('discardConfirm'),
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
        open={pendingContact !== null}
        onOpenChange={(open) => !open && setPendingContact(null)}
      >
        <DialogContent
          title={invoiceText('contactSwitchTitle')}
          description={invoiceText('contactSwitchText')}
          footer={
            <DialogFooter
              cancelLabel={invoiceText('contactSwitchKeep')}
              confirm={{
                label: invoiceText('contactSwitchConfirm'),
                onClick: () => {
                  if (pendingContact) {
                    const { id, ...data } = pendingContact;
                    applyDefaults(id, data);
                  }
                  setPendingContact(null);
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
          title={invoiceText('leaveTitle')}
          description={invoiceText('leaveText')}
          footer={
            <DialogFooter
              tone="critical"
              cancelLabel={invoiceText('leaveStay')}
              confirm={{
                label: invoiceText('leaveGo'),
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
