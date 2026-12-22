// Eingang (RCP-15): the attachments BillJack took from the mailbox. Everything a
// mail says about itself – sender, subject, file name – is shown as plain text, never as a link
// and never rendered. A draft is opened in the receipt editor; discarding asks first. Nothing here
// finalizes or allocates. An e-invoice naming other bank details than before stays marked until a
// person confirms having checked them by a second way; the entry also says
// whether the sender is a contact and why the AI did not read it on its own.
import type {
  InboxAiReading,
  InboxItem,
  InboxItemState,
  InboxItemView,
  InboxSkipReason,
} from '@billjack/contracts';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { FileText, Landmark, Settings, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { isApiError, useApiClient, useCan } from '../../api/index.ts';
import {
  Badge,
  Banner,
  Button,
  DataTable,
  DataTableLead,
  DataTableLoadMore,
  DataTableSub,
  Dialog,
  DialogContent,
  DialogFooter,
  EmptyState,
  ListPage,
  PageHeader,
  PageHeaderAside,
  Tabs,
  toast,
  type BadgeTone,
  type DataTableColumn,
  type IconComponent,
} from '../../ui/index.ts';
import { eInvoiceFindingText } from '../receipts/public.ts';
import { itemFilePath, itemsOptions, useConfirmBankDetails, useDismissItem } from './api.ts';
import { inboxText, type InboxMessageKey } from './inbox.messages.ts';

const VIEWS: readonly InboxItemView[] = ['open', 'skipped', 'done', 'all'];

const when = new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short' });

const STATE: Record<InboxItemState, { label: InboxMessageKey; tone: BadgeTone }> = {
  pending: { label: 'stateOpen', tone: 'muted' },
  draft: { label: 'stateDraft', tone: 'accent' },
  failed: { label: 'stateFailed', tone: 'warning' },
  finalized: { label: 'stateFinalized', tone: 'positive' },
  discarded: { label: 'stateDiscarded', tone: 'muted' },
  skipped: { label: 'stateSkipped', tone: 'neutral' },
};

const SKIP: Record<InboxSkipReason, InboxMessageKey> = {
  too_many_attachments: 'skipTooMany',
  too_large: 'skipTooLarge',
  run_limit: 'skipRunLimit',
  archive: 'skipArchive',
  type_not_supported: 'skipType',
  content_not_allowed: 'skipContent',
  empty: 'skipEmpty',
  too_deep: 'skipTooDeep',
};

const AI_READING: Record<InboxAiReading, InboxMessageKey> = {
  queued: 'aiQueued',
  unknown_sender: 'aiUnknownSender',
  share_used: 'aiShareUsed',
  limit_reached: 'aiLimitReached',
};

const openBankCheck = (item: InboxItem): boolean =>
  item.bankCheck !== null && item.bankCheck.confirmedAt === null;

function eInvoiceLabel(item: InboxItem): string | null {
  if (item.eInvoice === null) return null;
  if (item.eInvoice.embedded) return inboxText('eInvoiceEmbedded');
  return inboxText(item.eInvoice.syntax === 'cii' ? 'eInvoiceCii' : 'eInvoiceUbl');
}

const STATE_ICON: Partial<Record<InboxItemState, IconComponent>> = { failed: TriangleAlert };

function StateCell({ item }: { item: InboxItem }) {
  const state = STATE[item.state];
  const icon = STATE_ICON[item.state] ?? FileText;
  return (
    <>
      <Badge tone={state.tone} icon={icon}>
        {inboxText(state.label)}
      </Badge>
      {item.skipReason !== null ? (
        <DataTableSub>{inboxText(SKIP[item.skipReason])}</DataTableSub>
      ) : null}
      {item.findings.map((finding) => (
        <DataTableSub key={finding}>{eInvoiceFindingText(finding)}</DataTableSub>
      ))}
      {item.aiReading !== null ? (
        <DataTableSub>{inboxText(AI_READING[item.aiReading])}</DataTableSub>
      ) : null}
      {item.bankCheck !== null ? (
        item.bankCheck.confirmedAt === null ? (
          <>
            <Badge tone="warning" icon={Landmark}>
              {inboxText('bankBadge')}
            </Badge>
            <DataTableSub>{inboxText('bankWarning')}</DataTableSub>
            <DataTableSub>{inboxText('bankIban', { iban: item.bankCheck.payeeIban })}</DataTableSub>
          </>
        ) : (
          <DataTableSub>
            {inboxText('bankConfirmedLine', {
              date: when.format(new Date(item.bankCheck.confirmedAt)),
            })}
          </DataTableSub>
        )
      ) : null}
    </>
  );
}

const getRowId = (row: InboxItem) => row.id;

export function InboxPage() {
  const client = useApiClient();
  const canWrite = useCan('write');
  const canManage = useCan('manage');
  const navigate = useNavigate();
  const [view, setView] = useState<InboxItemView>('open');
  const [dismissing, setDismissing] = useState<InboxItem | null>(null);
  const [confirmingBank, setConfirmingBank] = useState<InboxItem | null>(null);
  const query = useInfiniteQuery(itemsOptions(client, view));
  const items = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);
  const counts = query.data?.pages[0]?.counts;

  const columns = useMemo<readonly DataTableColumn<InboxItem>[]>(
    () => [
      {
        key: 'file',
        header: inboxText('colFile'),
        cell: (row) => (
          <>
            <DataTableLead primary>{row.fileName}</DataTableLead>
            {eInvoiceLabel(row) ? <DataTableSub>{eInvoiceLabel(row)}</DataTableSub> : null}
          </>
        ),
        wrap: 'anywhere',
        stack: 'lead',
      },
      {
        key: 'from',
        header: inboxText('colFrom'),
        cell: (row) => (
          <>
            {row.message.fromAddress ?? inboxText('fromUnknown')}
            <DataTableSub>
              {inboxText(row.message.knownSender ? 'senderKnown' : 'senderUnknown')}
            </DataTableSub>
            <DataTableSub>{row.message.subject ?? inboxText('subjectNone')}</DataTableSub>
            <DataTableSub>{inboxText('folderLine', { folder: row.message.folder })}</DataTableSub>
          </>
        ),
        wrap: 'anywhere',
        stack: 'meta',
      },
      {
        key: 'received',
        header: inboxText('colReceived'),
        cell: (row) => when.format(new Date(row.message.receivedAt)),
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'state',
        header: inboxText('colState'),
        cell: (row) => <StateCell item={row} />,
        stack: 'foot',
      },
    ],
    [],
  );

  const fetchNext = () => {
    void query.fetchNextPage();
  };

  const table =
    query.isError && query.data === undefined ? (
      <EmptyState
        kind="error"
        title={inboxText('errorTitle')}
        description={inboxText('errorText')}
        actions={
          <Button
            variant="secondary"
            onClick={() => {
              void query.refetch();
            }}
          >
            {inboxText('retry')}
          </Button>
        }
      />
    ) : query.isSuccess && items.length === 0 ? (
      view === 'open' ? (
        <EmptyState
          kind="done"
          title={inboxText('emptyOpenTitle')}
          description={inboxText('emptyOpenText')}
        />
      ) : (
        <EmptyState kind="no-results" title={inboxText('emptyTitle')} />
      )
    ) : (
      <DataTable
        label={inboxText('tableLabel')}
        columns={columns}
        data={items}
        getRowId={getRowId}
        state={
          query.isPending
            ? { kind: 'loading', what: inboxText('tablePlural') }
            : query.isFetchNextPageError
              ? { kind: 'retry', message: inboxText('errorTitle'), onRetry: fetchNext }
              : { kind: 'ready' }
        }
        onRowOpen={(row) => {
          if (row.receiptId !== null) {
            void navigate({ to: '/receipts/$receiptId', params: { receiptId: row.receiptId } });
          }
        }}
        rowActions={{
          visible: 'always',
          render: (row) => (
            <div className="flex flex-wrap gap-2">
              {row.fileId !== null ? (
                <Button variant="quiet" size="sm" asChild>
                  <a
                    href={itemFilePath(client, row.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={inboxText('previewLabel', { name: row.fileName })}
                  >
                    {inboxText('preview')}
                  </a>
                </Button>
              ) : null}
              {row.receiptId !== null ? (
                <Button variant="secondary" size="sm" asChild>
                  <Link
                    to="/receipts/$receiptId"
                    params={{ receiptId: row.receiptId }}
                    aria-label={inboxText('openLabel', { name: row.fileName })}
                  >
                    {row.state === 'draft' ? inboxText('open') : inboxText('showReceipt')}
                  </Link>
                </Button>
              ) : null}
              {canWrite && openBankCheck(row) ? (
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={inboxText('bankConfirmLabel', { name: row.fileName })}
                  onClick={() => {
                    setConfirmingBank(row);
                  }}
                >
                  {inboxText('bankConfirm')}
                </Button>
              ) : null}
              {canWrite && row.state !== 'finalized' && row.state !== 'discarded' ? (
                <Button
                  variant="quiet"
                  size="sm"
                  aria-label={inboxText('dismissLabel', { name: row.fileName })}
                  onClick={() => {
                    setDismissing(row);
                  }}
                >
                  {inboxText('dismiss')}
                </Button>
              ) : null}
            </div>
          ),
        }}
      >
        {query.hasNextPage ? (
          <DataTableLoadMore loading={query.isFetchingNextPage} onLoadMore={fetchNext} />
        ) : null}
      </DataTable>
    );

  const bankChecks = items.filter(openBankCheck).length;
  const shareUsed = items.some((item) => item.aiReading === 'share_used');
  const notices =
    bankChecks > 0 || shareUsed ? (
      <div className="flex flex-col gap-3">
        {bankChecks > 0 ? (
          <Banner tone="warning" title={inboxText('bankBannerTitle', { count: bankChecks })}>
            {inboxText('bankBannerText')}
          </Banner>
        ) : null}
        {shareUsed ? (
          <Banner tone="info" title={inboxText('aiShareBannerTitle')}>
            {inboxText('aiShareBannerText')}
          </Banner>
        ) : null}
      </div>
    ) : null;

  const tabLabel: Record<InboxItemView, InboxMessageKey> = {
    open: 'tabOpen',
    skipped: 'tabSkipped',
    done: 'tabDone',
    all: 'tabAll',
  };

  return (
    <>
      <ListPage
        header={
          <PageHeader
            title={inboxText('pageTitle')}
            subtitle={inboxText('pageLead')}
            aside={
              canManage ? (
                <PageHeaderAside
                  actions={
                    <Button variant="secondary" icon={Settings} asChild>
                      <Link to="/settings/inbox">{inboxText('settingsLink')}</Link>
                    </Button>
                  }
                />
              ) : undefined
            }
          />
        }
        tabs={
          <Tabs
            aria-label={inboxText('tabsLabel')}
            value={view}
            onValueChange={(value) => {
              setView(VIEWS.find((candidate) => candidate === value) ?? 'open');
            }}
            items={VIEWS.map((value) => {
              const count = value === 'all' || counts === undefined ? undefined : counts[value];
              return {
                value,
                label: inboxText(tabLabel[value]),
                ...(count === undefined
                  ? {}
                  : { count, countLabel: inboxText('countLabel', { count }) }),
              };
            })}
          />
        }
        table={
          notices ? (
            <div className="flex flex-col gap-4">
              {notices}
              {table}
            </div>
          ) : (
            table
          )
        }
      />
      {confirmingBank ? (
        <BankConfirmDialog
          item={confirmingBank}
          onClose={() => {
            setConfirmingBank(null);
          }}
        />
      ) : null}
      {dismissing ? (
        <DismissDialog
          item={dismissing}
          onClose={() => {
            setDismissing(null);
          }}
        />
      ) : null}
    </>
  );
}

function DismissDialog({ item, onClose }: { item: InboxItem; onClose: () => void }) {
  const dismiss = useDismissItem();
  const confirm = async () => {
    if (dismiss.isPending) return;
    try {
      await dismiss.mutateAsync(item.id);
      toast({ tone: 'positive', title: inboxText('dismissed') });
    } catch (error) {
      toast({
        tone: 'critical',
        title:
          isApiError(error) && error.code === 'INBOX_ITEM_STATE_CONFLICT'
            ? inboxText('dismissConflict')
            : inboxText('dismissFailed'),
      });
    }
    onClose();
  };
  return (
    <Dialog
      variant="confirm"
      open
      onOpenChange={(open) => {
        if (!open && !dismiss.isPending) onClose();
      }}
    >
      <DialogContent
        busy={dismiss.isPending}
        title={inboxText('dismissTitle')}
        description={inboxText('dismissText', { name: item.fileName })}
        footer={
          <DialogFooter
            confirm={{
              label: inboxText('dismissConfirm'),
              loading: dismiss.isPending,
              onClick: () => {
                void confirm();
              },
            }}
          />
        }
      />
    </Dialog>
  );
}

function BankConfirmDialog({ item, onClose }: { item: InboxItem; onClose: () => void }) {
  const confirmBank = useConfirmBankDetails();
  const confirm = async () => {
    if (confirmBank.isPending) return;
    try {
      await confirmBank.mutateAsync(item.id);
      toast({ tone: 'positive', title: inboxText('bankConfirmed') });
    } catch {
      toast({ tone: 'critical', title: inboxText('bankConfirmFailed') });
    }
    onClose();
  };
  return (
    <Dialog
      variant="confirm"
      open
      onOpenChange={(open) => {
        if (!open && !confirmBank.isPending) onClose();
      }}
    >
      <DialogContent
        busy={confirmBank.isPending}
        title={inboxText('bankConfirmTitle')}
        description={inboxText('bankConfirmText', { iban: item.bankCheck?.payeeIban ?? '' })}
        footer={
          <DialogFooter
            confirm={{
              label: inboxText('bankConfirm'),
              loading: confirmBank.isPending,
              onClick: () => {
                void confirm();
              },
            }}
          />
        }
      />
    </Dialog>
  );
}
