// One fixed asset (RCP-16, R-AFA-02, R-AFA-03): its schedule year by year (planned, booked, locked)
// and its facts; change the terms, record a disposal (date, proceeds; the residual book value is
// calculated), or remove it while nothing is booked.
import {
  ASSET_DISPOSAL_KINDS,
  type Asset,
  type AssetDisposalKind,
  type AssetScheduleYear,
} from '@billjack/contracts';
import { lowValueCheck } from '@billjack/domain';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { useApiClient, useCan } from '../../api/index.ts';
import {
  Banner,
  Button,
  Card,
  Checkbox,
  DataTable,
  DateInput,
  DetailPage,
  Dialog,
  DialogContent,
  DialogFooter,
  EmptyState,
  FormField,
  Input,
  KeyValueList,
  MoneyInput,
  PageHeader,
  PageHeaderAside,
  PageHeaderCrumbs,
  Select,
  formatDate,
  formatMoney,
  toast,
  type DataTableColumn,
} from '../../ui/index.ts';
import {
  assetOptions,
  errorText,
  saleInvoiceOptions,
  useDisposeAsset,
  useRemoveAsset,
  useUpdateAsset,
} from './api.ts';
import { assetText } from './assets.messages.ts';
import { AssetTermsForm, requestOf, termsOf, type TermsState } from './AssetTermsForm.tsx';

export function methodText(asset: Pick<Asset, 'method' | 'usefulLifeMonths'>): string {
  return assetText(`method_${asset.method}`, { months: asset.usefulLifeMonths ?? 0 });
}

const scheduleColumns: DataTableColumn<AssetScheduleYear>[] = [
  {
    key: 'year',
    header: assetText('colYear'),
    cell: (row) => String(row.taxYear),
    nowrap: true,
    stack: 'lead',
  },
  {
    key: 'months',
    header: assetText('colMonths'),
    cell: (row) => String(row.months),
    align: 'end',
    stack: 'meta',
  },
  {
    key: 'planned',
    header: assetText('colPlanned'),
    cell: (row) => formatMoney(row.plannedCents),
    align: 'end',
    nowrap: true,
    stack: 'amount',
  },
  {
    key: 'booked',
    header: assetText('colBooked'),
    cell: (row) =>
      row.locked
        ? `${formatMoney(row.bookedCents)} · ${assetText('yearLocked')}`
        : row.pendingCents !== 0
          ? `${formatMoney(row.bookedCents)} · ${assetText('yearPending', {
              amount: formatMoney(row.pendingCents),
            })}`
          : formatMoney(row.bookedCents),
    align: 'end',
    nowrap: true,
    stack: 'foot',
  },
  {
    key: 'bookValue',
    header: assetText('colBookValue'),
    cell: (row) => formatMoney(row.bookValueEndCents),
    align: 'end',
    nowrap: true,
    stack: false,
  },
];

function EditDialog({ asset, onClose }: { readonly asset: Asset; readonly onClose: () => void }) {
  const update = useUpdateAsset(asset.id);
  const [state, setState] = useState<TermsState>(() => termsOf(asset));
  const [submitted, setSubmitted] = useState(false);
  const save = async () => {
    setSubmitted(true);
    const body = requestOf(state);
    if (!body || update.isPending) return;
    try {
      await update.mutateAsync(body);
      toast({ tone: 'positive', title: assetText('savedToast') });
      onClose();
    } catch (error) {
      toast({ tone: 'critical', title: errorText(error) });
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !update.isPending && onClose()}>
      <DialogContent
        busy={update.isPending}
        title={assetText('edit')}
        description={asset.editable ? undefined : assetText('notEditable')}
        footer={
          <DialogFooter
            cancelLabel={assetText('cancel')}
            confirm={{
              label: assetText('save'),
              loading: update.isPending,
              onClick: () => {
                void save();
              },
            }}
          />
        }
      >
        <AssetTermsForm
          state={state}
          onChange={setState}
          submitted={submitted}
          termsLocked={!asset.editable}
          lowValue={
            asset.method === 'gwg'
              ? 'allowed'
              : lowValueCheck({ grossCents: asset.costCents, statedTaxCents: asset.inputTaxCents })
          }
        />
      </DialogContent>
    </Dialog>
  );
}

/** The value of the invoice select that names no invoice. */
const NO_INVOICE = 'none';

function DisposeDialog({
  asset,
  onClose,
}: {
  readonly asset: Asset;
  readonly onClose: () => void;
}) {
  const client = useApiClient();
  const dispose = useDisposeAsset(asset.id);
  const [kind, setKind] = useState<AssetDisposalKind>('sale');
  const [disposedOn, setDisposedOn] = useState<string | null>(null);
  const [proceeds, setProceeds] = useState<number | null>(0);
  const [zeroConfirmed, setZeroConfirmed] = useState(false);
  const [invoiceId, setInvoiceId] = useState<string>(NO_INVOICE);
  const [note, setNote] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const invoices = useQuery({
    ...saleInvoiceOptions(client, asset.acquiredOn),
    enabled: kind === 'sale',
  });

  const value = kind === 'scrapped' ? 0 : proceeds;
  const trimmed = note.trim() === '' ? null : note.trim();
  // R-AFA-03: a withdrawal at 0 € is confirmed and explained.
  const zeroMissing = kind === 'withdrawal' && value === 0 && !zeroConfirmed;
  const reasonMissing = kind === 'withdrawal' && value === 0 && trimmed === null;

  const confirm = async () => {
    setSubmitted(true);
    if (disposedOn === null || value === null || dispose.isPending) return;
    if (zeroMissing || reasonMissing) return;
    try {
      await dispose.mutateAsync({
        kind,
        disposedOn,
        proceedsCents: value,
        invoiceId: kind === 'sale' && invoiceId !== NO_INVOICE ? invoiceId : null,
        zeroValueConfirmed: kind === 'withdrawal' && value === 0 && zeroConfirmed,
        note: trimmed,
      });
      toast({ tone: 'positive', title: assetText('disposedToast') });
      onClose();
    } catch (error) {
      toast({ tone: 'critical', title: errorText(error) });
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !dispose.isPending && onClose()}>
      <DialogContent
        busy={dispose.isPending}
        title={assetText('disposeTitle')}
        description={assetText('disposeText')}
        footer={
          <DialogFooter
            cancelLabel={assetText('cancel')}
            confirm={{
              label: assetText('disposeConfirm'),
              loading: dispose.isPending,
              onClick: () => {
                void confirm();
              },
            }}
          />
        }
      >
        <div className="flex flex-col gap-4">
          <FormField label={assetText('fieldDisposalKind')} required>
            <Select
              options={ASSET_DISPOSAL_KINDS.map((entry) => ({
                value: entry,
                label: assetText(`disposalKind_${entry}`),
              }))}
              value={kind}
              onValueChange={(next) => {
                setKind(ASSET_DISPOSAL_KINDS.find((entry) => entry === next) ?? 'sale');
              }}
            />
          </FormField>
          <FormField
            label={assetText('fieldDisposedOn')}
            required
            error={submitted && disposedOn === null ? assetText('required') : undefined}
          >
            <DateInput min={asset.acquiredOn} value={disposedOn} onValueChange={setDisposedOn} />
          </FormField>
          {kind === 'scrapped' ? null : (
            <FormField
              label={assetText(kind === 'withdrawal' ? 'fieldWithdrawalValue' : 'fieldProceeds')}
              hint={assetText(
                kind === 'withdrawal' ? 'fieldWithdrawalValueHint' : 'fieldProceedsHint',
              )}
              required
              error={
                submitted && proceeds === null
                  ? assetText('required')
                  : submitted && zeroMissing
                    ? assetText('withdrawalZeroRequired')
                    : undefined
              }
            >
              <MoneyInput value={proceeds} onValueChange={setProceeds} />
            </FormField>
          )}
          {kind === 'withdrawal' && value === 0 ? (
            <Checkbox
              label={assetText('withdrawalZero')}
              description={assetText('withdrawalZeroHint')}
              checked={zeroConfirmed}
              onCheckedChange={setZeroConfirmed}
            />
          ) : null}
          {kind === 'sale' ? (
            <FormField
              label={assetText('fieldSaleInvoice')}
              hint={assetText('fieldSaleInvoiceHint')}
            >
              <Select
                options={[
                  { value: NO_INVOICE, label: assetText('saleInvoiceNone') },
                  ...(invoices.data ?? []).map((invoice) => ({
                    value: invoice.id,
                    label: assetText('saleInvoiceOption', {
                      number: invoice.number ?? '–',
                      recipient: invoice.recipientName ?? '–',
                      amount: formatMoney(invoice.grossCents),
                    }),
                  })),
                ]}
                value={invoiceId}
                onValueChange={setInvoiceId}
              />
            </FormField>
          ) : null}
          <FormField
            label={assetText('fieldNote')}
            required={kind === 'withdrawal' && value === 0}
            error={submitted && reasonMissing ? assetText('withdrawalReasonRequired') : undefined}
          >
            <Input
              value={note}
              maxLength={1000}
              onChange={(event) => {
                setNote(event.target.value);
              }}
            />
          </FormField>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function RemoveDialog({ asset, onClose }: { readonly asset: Asset; readonly onClose: () => void }) {
  const remove = useRemoveAsset(asset.id);
  const navigate = useNavigate();
  const confirm = async () => {
    if (remove.isPending) return;
    try {
      await remove.mutateAsync();
      toast({ tone: 'positive', title: assetText('removedToast') });
      void navigate({ to: '/receipts/$receiptId', params: { receiptId: asset.receiptId } });
    } catch (error) {
      toast({ tone: 'critical', title: errorText(error) });
      onClose();
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !remove.isPending && onClose()}>
      <DialogContent
        busy={remove.isPending}
        tone="critical"
        size="sm"
        title={assetText('removeTitle')}
        description={assetText('removeText')}
        footer={
          <DialogFooter
            tone="critical"
            cancelLabel={assetText('cancel')}
            confirm={{
              label: assetText('removeConfirm'),
              loading: remove.isPending,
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

type Open = 'edit' | 'dispose' | 'remove' | null;

function factsOf(asset: Asset) {
  return [
    { label: assetText('factAcquired'), value: formatDate(asset.acquiredOn) },
    { label: assetText('factCost'), value: formatMoney(asset.costCents) },
    ...(asset.inputTaxCents === null
      ? []
      : [{ label: assetText('factInputTax'), value: formatMoney(asset.inputTaxCents) }]),
    ...(asset.privateSharePct > 0
      ? [
          {
            label: assetText('factPrivate'),
            value: assetText('factPrivateValue', {
              pct: asset.privateSharePct,
              amount: formatMoney(asset.privateCents),
            }),
          },
        ]
      : []),
    { label: assetText('factBasis'), value: formatMoney(asset.basisCents) },
    { label: assetText('factMethod'), value: methodText(asset) },
    { label: assetText('factCategory'), value: asset.categoryName ?? '–' },
    { label: assetText('factBooked'), value: formatMoney(asset.bookedCents) },
    { label: assetText('factBookValue'), value: formatMoney(asset.bookValueCents) },
    ...(asset.note ? [{ label: assetText('factNote'), value: asset.note }] : []),
    {
      label: assetText('factReceipt'),
      value: (
        <Link
          to="/receipts/$receiptId"
          params={{ receiptId: asset.receiptId }}
          className="text-link"
        >
          {assetText('factReceiptLink')}
        </Link>
      ),
    },
  ];
}

function AssetView({ asset }: { readonly asset: Asset }) {
  const canWrite = useCan('write');
  const [open, setOpen] = useState<Open>(null);
  const close = () => {
    setOpen(null);
  };
  const disposal = asset.disposal;
  return (
    <>
      <DetailPage
        header={
          <PageHeader
            context={
              <PageHeaderCrumbs
                items={[
                  {
                    label: assetText('detailBack'),
                    asChild: true as const,
                    children: <Link to="/assets" />,
                  },
                  { label: asset.name },
                ]}
              />
            }
            title={asset.name}
            subtitle={methodText(asset)}
            aside={
              canWrite ? (
                <PageHeaderAside
                  actions={
                    <>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setOpen('edit');
                        }}
                      >
                        {assetText('edit')}
                      </Button>
                      {disposal === null ? (
                        <Button
                          variant="secondary"
                          onClick={() => {
                            setOpen('dispose');
                          }}
                        >
                          {assetText('dispose')}
                        </Button>
                      ) : null}
                      {asset.removable ? (
                        <Button
                          variant="secondary"
                          onClick={() => {
                            setOpen('remove');
                          }}
                        >
                          {assetText('remove')}
                        </Button>
                      ) : null}
                    </>
                  }
                />
              ) : undefined
            }
          />
        }
        banner={
          disposal ? (
            <Banner
              variant="box"
              tone="locked"
              title={assetText(
                disposal.kind === 'withdrawal' ? 'disposalFactsWithdrawal' : 'disposalFacts',
                {
                  date: formatDate(disposal.disposedOn),
                  proceeds: formatMoney(disposal.proceedsCents),
                  bookValue: formatMoney(disposal.bookValueCents),
                },
              )}
            />
          ) : undefined
        }
        primary={
          <Card title={assetText('scheduleTitle')}>
            <Card.Section>
              <DataTable
                label={assetText('scheduleLabel')}
                columns={scheduleColumns}
                data={asset.schedule}
                getRowId={(row) => String(row.taxYear)}
              />
            </Card.Section>
          </Card>
        }
        secondary={
          <Card title={assetText('factsTitle')}>
            <Card.Section>
              <KeyValueList aria-label={assetText('factsTitle')} items={factsOf(asset)} />
            </Card.Section>
          </Card>
        }
      />
      {open === 'edit' ? <EditDialog asset={asset} onClose={close} /> : null}
      {open === 'dispose' ? <DisposeDialog asset={asset} onClose={close} /> : null}
      {open === 'remove' ? <RemoveDialog asset={asset} onClose={close} /> : null}
    </>
  );
}

export function AssetPage() {
  const client = useApiClient();
  const params: Record<string, unknown> = useParams({ strict: false });
  const id = typeof params['assetId'] === 'string' ? params['assetId'] : '';
  const asset = useQuery(assetOptions(client, id));
  if (asset.isError) {
    return (
      <EmptyState
        kind="error"
        title={assetText('notFound')}
        actions={
          <Button variant="secondary" asChild>
            <Link to="/assets">{assetText('detailBack')}</Link>
          </Button>
        }
      />
    );
  }
  if (!asset.data) return <Card title={assetText('scheduleTitle')} />;
  return <AssetView asset={asset.data} />;
}
