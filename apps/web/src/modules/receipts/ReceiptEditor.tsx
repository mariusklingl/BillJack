// The editor of a draft (SCR-31): the file left, the form right. Everything typed is saved by
// itself a moment later, one request at a time with the revision of the last answer (R-BEL-03).
// The check of the domain runs on every change and puts what is missing or noteworthy at the
// field; "Festschreiben" (⌘↵) opens the last look. A role that may only read sees everything and
// changes nothing.
import { checkReceipt, receiptTotal } from '@billjack/domain';
import type { Category, Receipt, ReceiptCheckFinding } from '@billjack/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useBlocker, useNavigate } from '@tanstack/react-router';
import { Eye, EyeOff, MoreHorizontal, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isApiError, useApiClient, useCan } from '../../api/index.ts';
import { ReceiptSuggestionSlot } from '../ai/public.ts';
import {
  Badge,
  Banner,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  IconButton,
  KeyboardBar,
  Menu,
  PageHeader,
  PageHeaderAside,
  PageHeaderCrumbs,
  PageHeaderNote,
  PageHeaderSaveState,
  toast,
} from '../../ui/index.ts';
import {
  categoriesOptions,
  receiptCheckOptions,
  receiptOptions,
  RECEIPTS_KEY,
  removeReceiptFile,
  replaceReceiptFile,
  useDiscardDraft,
} from './api.ts';
import { focusField } from './check-messages.ts';
import { eInvoiceNotice, useEInvoiceReading } from './e-invoice.ts';
import { EditorLayout } from './components/EditorLayout.tsx';
import { FilePanel } from './components/FilePanel.tsx';
import { FinalizeDialog } from './components/FinalizeDialog.tsx';
import { ForeignCurrencySection } from './components/ForeignCurrencySection.tsx';
import { HeaderSection } from './components/HeaderSection.tsx';
import { ItemsSection } from './components/ItemsSection.tsx';
import { NotesSection } from './components/NotesSection.tsx';
import { PaymentSection } from './components/PaymentSection.tsx';
import { ReverseChargeSection } from './components/ReverseChargeSection.tsx';
import { today } from './dates.ts';
import {
  contentOf,
  emptyItem,
  formOfReceipt,
  type DetailKey,
  type FormState,
  type ItemDraft,
} from './editor-state.ts';
import { receiptText } from './receipts.messages.ts';
import { useDraftSync } from './use-draft-sync.ts';
import { useReturnFocus } from './use-return-focus.ts';

const AUTOSAVE_DELAY_MS = 800;

/** Findings about something that is not there yet: shown once the person asked to finalize. */
const MISSING_CODES: ReadonlySet<ReceiptCheckFinding['code']> = new Set([
  'receipt_date_missing',
  'counterparty_missing',
  'items_missing',
  'item_category_missing',
  'item_amount_missing',
  'item_detail_missing',
  'paid_on_missing',
  'file_missing',
]);

/** A draft always shows at least one line to fill in. */
function withOneItem(form: FormState): FormState {
  return form.items.length > 0 ? form : { ...form, items: [emptyItem()] };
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
  if (seconds < 5) return receiptText('agoNow');
  if (seconds < 60) return receiptText('agoSeconds', { count: seconds });
  return receiptText('agoMinutes', { count: Math.floor(seconds / 60) });
}

export type ReceiptEditorProps = {
  receipt: Receipt;
  onReload: () => void;
  /** Test seam: how long after the last change the draft is saved. */
  autosaveDelayMs?: number;
};

export function ReceiptEditor({
  receipt,
  onReload,
  autosaveDelayMs = AUTOSAVE_DELAY_MS,
}: ReceiptEditorProps) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const canWrite = useCan('write');
  const disabled = !canWrite;
  // What the upload of this draft read from an e-invoice (RCP-13), while this tab remembers it.
  const reading = useEInvoiceReading(receipt.id);
  const notice = reading ? eInvoiceNotice(reading) : null;

  const [initial] = useState(() => withOneItem(formOfReceipt(receipt)));
  const [form, setForm] = useState<FormState>(initial);
  const [unreadable, setUnreadable] = useState<Readonly<Record<string, boolean>>>({});
  const [showFile, setShowFile] = useState(true);
  const [finalizing, setFinalizing] = useState(false);
  const returnFocus = useReturnFocus();
  const [discarding, setDiscarding] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const openFinalize = useCallback(() => {
    returnFocus.remember();
    setRevealed(true);
    setFinalizing(true);
  }, [returnFocus]);
  const [fileBusy, setFileBusy] = useState(false);
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const [chosen, setChosen] = useState<ReadonlyMap<string, Category>>(new Map());
  const allowLeave = useRef(false);

  const patch = useCallback((change: Partial<FormState>) => {
    setForm((current) => {
      const next = { ...current, ...change };
      // Another kind of receipt: the categories of the old kind do not fit, and § 13b is for
      // expenses only.
      if (change.direction !== undefined && change.direction !== current.direction) {
        return {
          ...next,
          reverseCharge: 'none',
          items: next.items.map((item) => ({ ...item, categoryId: null })),
        };
      }
      return next;
    });
  }, []);

  const { content, errors } = useMemo(() => contentOf(form), [form]);
  const initialContent = useMemo(() => contentOf(initial).content, [initial]);
  const hasUnreadable = Object.values(unreadable).some(Boolean);
  const totalCents = receiptTotal(content.items);

  const sync = useDraftSync({
    receiptId: receipt.id,
    initial: { revision: receipt.revision, content: initialContent },
    content,
    unreadable: Object.keys(errors).length > 0 || hasUnreadable,
    enabled: canWrite,
    delayMs: autosaveDelayMs,
    onImmutable: () => {
      allowLeave.current = true;
      // Finalized elsewhere: the page shows it as it is now.
      void queryClient.invalidateQueries({ queryKey: [...RECEIPTS_KEY, 'detail', receipt.id] });
    },
  });

  // Categories: the list tells what a draft points to; a category just chosen is known at once.
  const categories = useQuery(categoriesOptions(client));
  const categoryById = useMemo(() => {
    const map = new Map<string, Category>();
    for (const category of categories.data?.items ?? []) map.set(category.id, category);
    for (const [id, category] of chosen) map.set(id, category);
    return map;
  }, [categories.data, chosen]);

  // The duplicates only the server knows; read again after every save.
  const check = useQuery({
    ...receiptCheckOptions(client, receipt.id, sync.savedAt ?? 0),
    enabled: canWrite,
    placeholderData: (previous) => previous,
  });

  const findings = useMemo<readonly ReceiptCheckFinding[]>(() => {
    if (!categories.isSuccess) return [];
    const known = new Map(
      [...categoryById].map(([id, category]) => [
        id,
        {
          direction: category.direction,
          group: category.group,
          archived: category.archivedAt !== null,
          requiredDetails: category.requiredDetails,
        },
      ]),
    );
    return checkReceipt({
      content,
      categories: known,
      hasFile: receipt.file !== null,
      today: today(),
      duplicates: check.data?.duplicates ?? [],
    });
  }, [categories.isSuccess, categoryById, content, receipt.file, check.data]);

  const shown = useMemo(
    () =>
      findings.filter(
        (finding) => finding.severity === 'info' || revealed || !MISSING_CODES.has(finding.code),
      ),
    [findings, revealed],
  );
  const blockers = findings.filter((finding) => finding.severity === 'blocker');

  // Leaving with something not yet saved asks first (the draft would lose the last words).
  const blocker = useBlocker({
    shouldBlockFn: () => sync.dirty && !allowLeave.current && canWrite,
    enableBeforeUnload: () => sync.dirty && canWrite,
    withResolver: true,
  });

  const discard = useDiscardDraft(receipt.id);
  const now = useNow(sync.savedAt !== null);

  const runDiscard = async () => {
    try {
      await discard.mutateAsync();
      toast({ tone: 'positive', title: receiptText('discarded') });
      allowLeave.current = true;
      await navigate({ to: '/receipts' });
    } catch {
      toast({ tone: 'critical', title: receiptText('discardFailed') });
    }
  };

  useEffect(() => {
    if (disabled) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !finalizing) {
        event.preventDefault();
        openFinalize();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [disabled, finalizing, openFinalize]);

  // The file goes over its own routes and does not touch the revision (an upload never makes the
  // autosave stale); only the file is taken over into what the page holds.
  const takeFile = (file: Receipt['file']) => {
    queryClient.setQueryData(receiptOptions(client, receipt.id).queryKey, (old) =>
      old === undefined ? old : { ...old, file },
    );
    void queryClient.invalidateQueries({ queryKey: [...RECEIPTS_KEY, 'check'] });
  };
  const attach = async (file: File) => {
    setFileBusy(true);
    setFileProblem(null);
    try {
      const result = await replaceReceiptFile(client, receipt.id, file);
      takeFile(result.receipt.file);
      toast({ tone: 'positive', title: receiptText('fileReplaced') });
    } catch (error) {
      setFileProblem(
        isApiError(error) && error.code === 'RECEIPT_E_INVOICE_UNREADABLE'
          ? receiptText('uploadEInvoiceUnreadable')
          : receiptText('fileFailed'),
      );
    } finally {
      setFileBusy(false);
    }
  };
  const removeFile = async () => {
    setFileBusy(true);
    setFileProblem(null);
    try {
      const result = await removeReceiptFile(client, receipt.id);
      takeFile(result.file);
      toast({ tone: 'positive', title: receiptText('fileRemoved') });
    } catch {
      setFileProblem(receiptText('fileFailed'));
    } finally {
      setFileBusy(false);
    }
  };

  const saveState =
    sync.display === 'saved' || sync.display === 'saving' || sync.display === 'error'
      ? sync.display
      : sync.display === 'invalid'
        ? 'error'
        : 'error';
  const savedText =
    sync.display === 'saved'
      ? sync.savedAt === null
        ? receiptText('saveNever')
        : receiptText('saveSaved', { ago: agoText(sync.savedAt, now) })
      : sync.display === 'invalid'
        ? receiptText('fixFirst')
        : sync.display === 'saving'
          ? receiptText('saveSaving')
          : receiptText('saveFailed');

  const ready = categories.isSuccess && blockers.length === 0;
  const onItemsChange = (items: readonly ItemDraft[]) => {
    patch({ items: [...items] });
  };
  const title = form.counterpartyName.trim() || receiptText('newReceiptTitle');

  return (
    <>
      <EditorLayout
        header={
          <div className="flex flex-col gap-4">
            {notice ? (
              <Banner variant="box" tone={notice.tone} title={notice.title}>
                {notice.text}
              </Banner>
            ) : null}
            {receipt.replacesReceiptId ? (
              <Banner
                variant="box"
                tone="info"
                title={receiptText('replacesBanner')}
                action={
                  <Button size="sm" variant="secondary" asChild>
                    <Link
                      to="/receipts/$receiptId"
                      params={{ receiptId: receipt.replacesReceiptId }}
                    >
                      {receiptText('replacesLink')}
                    </Link>
                  </Button>
                }
              />
            ) : null}
            {sync.display === 'stale' ? (
              <Banner
                variant="box"
                tone="critical"
                title={receiptText('staleTitle')}
                action={
                  <Button size="sm" variant="secondary" onClick={onReload}>
                    {receiptText('staleReload')}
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
                    ? receiptText('saveErrorRejected')
                    : receiptText('saveErrorText')
                }
                action={
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      void sync.flush();
                    }}
                  >
                    {receiptText('retry')}
                  </Button>
                }
              />
            ) : null}
            <PageHeader
              context={
                <PageHeaderCrumbs
                  items={[
                    {
                      label: receiptText('listTitle'),
                      asChild: true as const,
                      children: <Link to="/receipts" />,
                    },
                    { label: receiptText('crumbDraft') },
                  ]}
                />
              }
              title={title}
              status={
                <>
                  <Badge tone="neutral">{receiptText('statusDraft')}</Badge>
                  {disabled ? null : (
                    <PageHeaderSaveState
                      state={saveState}
                      onRetry={() => {
                        void sync.flush();
                      }}
                    >
                      {savedText}
                    </PageHeaderSaveState>
                  )}
                </>
              }
              {...(disabled
                ? {
                    note: (
                      <PageHeaderNote tone="role">
                        {receiptText('readOnlyTitle')} {receiptText('readOnlyText')}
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
                            <IconButton icon={MoreHorizontal} label={receiptText('moreActions')} />
                          }
                        >
                          <Menu.Item
                            icon={Trash2}
                            onSelect={() => {
                              setDiscarding(true);
                            }}
                          >
                            {receiptText('discard')}
                          </Menu.Item>
                        </Menu>
                      )}
                      <Button
                        variant="secondary"
                        icon={showFile ? EyeOff : Eye}
                        onClick={() => {
                          setShowFile((shown) => !shown);
                        }}
                      >
                        {showFile ? receiptText('fileHide') : receiptText('fileShow')}
                      </Button>
                      {disabled ? null : (
                        <Button variant="primary" shortcut="⌘↵" onClick={openFinalize}>
                          {receiptText('finalize')}
                        </Button>
                      )}
                    </>
                  }
                  {...(disabled
                    ? {}
                    : {
                        note: (
                          <PageHeaderNote>
                            {ready ? receiptText('allGood') : receiptText('finalizeNote')}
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
            {receipt.file ? (
              <ReceiptSuggestionSlot
                receiptId={receipt.id}
                prepare={async () => ((await sync.flush()) ? sync.revision() : null)}
                onFilled={onReload}
              />
            ) : null}
            <HeaderSection
              form={form}
              errors={errors}
              findings={shown}
              unreadable={unreadable}
              disabled={disabled}
              onChange={patch}
              onUnreadable={(field, bad) => {
                setUnreadable((current) => ({ ...current, [field]: bad }));
              }}
            />
            <div className="flex flex-col gap-4">
              <ItemsSection
                items={form.items}
                direction={form.direction}
                errors={errors}
                findings={shown}
                totalCents={totalCents}
                disabled={disabled}
                requiredDetailsOf={(id): readonly DetailKey[] =>
                  id === null ? [] : (categoryById.get(id)?.requiredDetails ?? [])
                }
                onItemsChange={onItemsChange}
                onCategoryChosen={(category) => {
                  setChosen((current) => new Map(current).set(category.id, category));
                  // A category that is recurring by default marks the receipt – never unmarks it.
                  if (category.isRecurringDefault) {
                    setForm((current) =>
                      current.isRecurring ? current : { ...current, isRecurring: true },
                    );
                  }
                }}
                onUnreadable={(field, bad) => {
                  setUnreadable((current) => ({ ...current, [field]: bad }));
                }}
              />
              <ForeignCurrencySection
                form={form}
                errors={errors}
                disabled={disabled}
                onChange={patch}
                onUnreadable={(field, bad) => {
                  setUnreadable((current) => ({ ...current, [field]: bad }));
                }}
              />
            </div>
            <ReverseChargeSection
              form={form}
              findings={shown}
              totalCents={totalCents}
              content={content}
              disabled={disabled}
              onChange={patch}
            />
            <PaymentSection
              form={form}
              errors={errors}
              findings={shown}
              unreadable={unreadable}
              disabled={disabled}
              onChange={patch}
              onUnreadable={(field, bad) => {
                setUnreadable((current) => ({ ...current, [field]: bad }));
              }}
            />
            <NotesSection form={form} errors={errors} disabled={disabled} onChange={patch} />
          </div>
        }
        footer={
          <KeyboardBar
            variant="footer"
            items={[
              { keys: ['⌘', '↵'], label: receiptText('finalize'), disabled },
              { keys: ['⇧', '↵'], label: receiptText('itemAdd'), disabled },
            ]}
          />
        }
        file={
          showFile ? (
            <div data-field="file">
              <FilePanel
                receipt={receipt}
                editable={canWrite}
                busy={fileBusy}
                problem={fileProblem}
                onAttach={(file) => {
                  void attach(file);
                }}
                onRemove={() => {
                  void removeFile();
                }}
                onProblem={setFileProblem}
              />
            </div>
          ) : null
        }
      />

      {finalizing ? (
        <FinalizeDialog
          receiptId={receipt.id}
          summary={{
            counterparty: form.counterpartyName.trim(),
            receiptDate: form.receiptDate,
            totalCents,
            itemCount: form.items.length,
            paymentMethod: form.paymentMethod,
            paidOn: form.paidOn,
          }}
          flush={sync.flush}
          revision={sync.revision}
          onJump={(path) => {
            setFinalizing(false);
            window.setTimeout(() => {
              focusField(path);
            }, 0);
          }}
          onReload={onReload}
          onClose={() => {
            setFinalizing(false);
            returnFocus.restore();
          }}
          onFinalized={(final) => {
            allowLeave.current = true;
            toast({ tone: 'positive', title: receiptText('finalized') });
            queryClient.setQueryData(receiptOptions(client, receipt.id).queryKey, final);
            // Not the detail (just set) and not the check: a check of a receipt that is no longer
            // a draft is refused with 409.
            void queryClient.invalidateQueries({
              queryKey: RECEIPTS_KEY,
              predicate: (entry) => entry.queryKey[1] !== 'detail' && entry.queryKey[1] !== 'check',
            });
          }}
        />
      ) : null}

      <Dialog open={discarding} onOpenChange={setDiscarding}>
        <DialogContent
          busy={discard.isPending}
          tone="critical"
          title={receiptText('discardTitle')}
          description={receiptText('discardText')}
          footer={
            <DialogFooter
              tone="critical"
              confirm={{
                label: receiptText('discardConfirm'),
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
          title={receiptText('leaveTitle')}
          description={receiptText('leaveText')}
          footer={
            <DialogFooter
              tone="critical"
              cancelLabel={receiptText('leaveStay')}
              confirm={{
                label: receiptText('leaveGo'),
                onClick: () => {
                  blocker.proceed?.();
                },
              }}
            />
          }
        />
      </Dialog>
    </>
  );
}
