// A receipt that is no draft any more (R-BEL-03, R-GOBD-04): finalized, partly or fully paid, or
// cancelled. Nothing here can be edited and nothing is sent when it is shown. The file is the
// stored original; the facts and positions are what was finalized. What can still be done is to
// download the file and – as long as nothing is paid on it – to cancel and enter it again.
import type { Receipt } from '@billjack/contracts';
import { Link, useNavigate } from '@tanstack/react-router';
import { Download, Ban } from 'lucide-react';
import { useState } from 'react';
import { useApiClient, useCan } from '../../api/index.ts';
import { AllocationCard } from '../allocation/public.ts';
import { ReceiptAssetsCard } from '../assets/public.ts';
import {
  Amount,
  Banner,
  Button,
  Card,
  DetailPage,
  KeyValueList,
  LineItemTable,
  LockMark,
  PageHeader,
  PageHeaderAside,
  PageHeaderCrumbs,
  StatusBadge,
  formatDate,
  formatMoney,
  toast,
  type KeyValueItem,
  type LineItem,
} from '../../ui/index.ts';
import { filePath } from './api.ts';
import { CancelDialog } from './components/CancelDialog.tsx';
import { FilePanel } from './components/FilePanel.tsx';
import { assumptionTexts, quarterText } from './components/ReverseChargeSection.tsx';
import { ActivityTimeline } from '../search/public.ts';
import { receiptText } from './receipts.messages.ts';
import { badgeOf } from './status.ts';
import { useReturnFocus } from './use-return-focus.ts';

const PAYMENT_TEXT = {
  bank: 'paymentBank',
  cash: 'paymentCash',
  private: 'paymentPrivate',
} as const;

const day = (value: string | null): string | null => (value === null ? null : formatDate(value));

function factsOf(receipt: Receipt): KeyValueItem[] {
  const items: KeyValueItem[] = [
    {
      label: receiptText('factCounterparty'),
      value:
        receipt.contactId !== null ? (
          <Link
            to="/contacts/$contactId"
            params={{ contactId: receipt.contactId }}
            className="text-link"
          >
            {receipt.counterpartyName}
          </Link>
        ) : (
          receipt.counterpartyName
        ),
    },
    { label: receiptText('factNumber'), value: receipt.number },
    { label: receiptText('factDate'), value: day(receipt.receiptDate) },
    receipt.servicePeriodStart !== null || receipt.servicePeriodEnd !== null
      ? {
          label: receiptText('factPeriod'),
          value: [day(receipt.servicePeriodStart), day(receipt.servicePeriodEnd)]
            .filter(Boolean)
            .join(' – '),
        }
      : { label: receiptText('factService'), value: day(receipt.serviceDate) },
    { label: receiptText('factDue'), value: day(receipt.dueDate) },
    {
      label: receiptText('factDirection'),
      value:
        receipt.direction === 'expense'
          ? receiptText('directionExpenseOne')
          : receiptText('directionIncomeOne'),
    },
    {
      label: receiptText('factPayment'),
      value: receiptText(PAYMENT_TEXT[receipt.paymentMethod]),
      ...(receipt.paidOn
        ? { sub: receiptText('factPaidOn') + ' ' + formatDate(receipt.paidOn) }
        : {}),
    },
    {
      label: receiptText('factTotal'),
      value: <Amount value={receipt.grossCents} weight="semibold" />,
    },
    { label: receiptText('factOpen'), value: <Amount value={receipt.openCents} /> },
  ];
  if (receipt.isRecurring) {
    items.push({ label: receiptText('factRecurring'), value: receiptText('factYes') });
  }
  if (receipt.original) {
    items.push({
      label: receiptText('factOriginal'),
      value: `${(receipt.original.amountCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })} ${receipt.original.currency}`,
    });
  }
  if (receipt.original && receipt.exchangeRate) {
    items.push({
      label: receiptText('factExchangeRate'),
      value: receiptText('factExchangeRateValue', {
        rate: Number(receipt.exchangeRate).toLocaleString('de-DE', {
          minimumFractionDigits: 4,
          maximumFractionDigits: 6,
        }),
        currency: receipt.original.currency,
        source: receiptText(
          receipt.exchangeRateSource === 'payment' ? 'factRateFromPayment' : 'factRateEstimated',
        ),
      }),
    });
  }
  if (receipt.reverseChargeResult) {
    const assumptions = receipt.reverseChargeResult.assumptions ?? [];
    const provisional = assumptions.includes('exchange_rate_estimated');
    items.push({
      label: receiptText('factReverseCharge'),
      value: receiptText(provisional ? 'factReverseChargeProvisional' : 'factReverseChargeValue', {
        tax: formatMoney(receipt.reverseChargeResult.taxCents),
        base: formatMoney(receipt.reverseChargeResult.baseCents),
        period: quarterText(receipt.reverseChargeResult.period),
      }),
      ...(assumptions.length > 0 ? { sub: assumptionTexts(assumptions).join(' ') } : {}),
    });
  }
  if (receipt.tags.length > 0) {
    items.push({ label: receiptText('factTags'), value: receipt.tags.join(', ') });
  }
  if (receipt.notes) items.push({ label: receiptText('factNotes'), value: receipt.notes });
  if (receipt.finalizedAt) {
    items.push({
      label: receiptText('factFinalized'),
      value: formatDate(receipt.finalizedAt.slice(0, 10)),
      locked: true,
    });
  }
  return items;
}

function rowsOf(receipt: Receipt): LineItem[] {
  return receipt.items.map((item) => ({
    id: item.id,
    name: item.categoryName ?? '–',
    description: [
      item.description,
      item.privateSharePct > 0 ? receiptText('privateOf', { pct: item.privateSharePct }) : null,
      item.statedTax
        ? receiptText('statedTaxOf', {
            amount: formatMoney(item.statedTax.cents),
            rate: String(item.statedTax.rateBp / 100),
          })
        : null,
    ]
      .filter(Boolean)
      .join('\n'),
    quantity: '',
    unit: '',
    unitPriceCents: null,
    amountCents: item.amountCents,
  }));
}

export function ReceiptDetail({ receipt }: { receipt: Receipt }) {
  const client = useApiClient();
  const navigate = useNavigate();
  const canWrite = useCan('write');
  const [cancelling, setCancelling] = useState(false);
  const returnFocus = useReturnFocus();
  const cancelled = receipt.status === 'cancelled';
  const title = receipt.counterpartyName ?? receipt.number ?? receiptText('detailTitleFallback');
  const finalizedOn = receipt.finalizedAt ? formatDate(receipt.finalizedAt.slice(0, 10)) : '';

  return (
    <>
      <DetailPage
        header={
          <PageHeader
            context={
              <PageHeaderCrumbs
                items={[
                  {
                    label: receiptText('detailBack'),
                    asChild: true as const,
                    children: <Link to="/receipts" />,
                  },
                  { label: title },
                ]}
              />
            }
            title={title}
            status={
              <>
                <StatusBadge status={badgeOf(receipt)} />
                <LockMark
                  variant="document"
                  meta={receiptText('detailLockMeta', { date: finalizedOn })}
                />
              </>
            }
            subtitle={[receipt.number, day(receipt.receiptDate)].filter(Boolean).join(' · ')}
            aside={
              <PageHeaderAside
                actions={
                  <>
                    {receipt.file ? (
                      <Button variant="secondary" icon={Download} asChild>
                        <a href={filePath(client, receipt.id, true)} download>
                          {receiptText('fileDownload')}
                        </a>
                      </Button>
                    ) : null}
                    {canWrite && !cancelled ? (
                      <Button
                        variant="secondary"
                        icon={Ban}
                        onClick={() => {
                          returnFocus.remember();
                          setCancelling(true);
                        }}
                      >
                        {receiptText('cancel')}
                      </Button>
                    ) : null}
                  </>
                }
              />
            }
          />
        }
        banner={
          cancelled ? (
            // CONTRACT-GAP: a cancelled receipt carries no link to the receipt entered again for
            // it (`replacedById`); the new draft links back (`replacesReceiptId`), and right after
            // cancelling the person is taken to it.
            <Banner
              variant="box"
              tone="warning"
              title={
                receipt.cancelReason
                  ? receiptText('cancelledBanner', {
                      date: day(receipt.cancelledAt?.slice(0, 10) ?? null) ?? '',
                      reason: receipt.cancelReason,
                    })
                  : receiptText('cancelledBannerNoReason', {
                      date: day(receipt.cancelledAt?.slice(0, 10) ?? null) ?? '',
                    })
              }
            />
          ) : (
            <Banner variant="box" tone="locked" title={receiptText('detailLead')} />
          )
        }
        primary={<FilePanel receipt={receipt} editable={false} />}
        secondary={
          <>
            {receipt.replacesReceiptId ? (
              <Banner
                variant="inline"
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
            <Card title={receiptText('factsTitle')}>
              <Card.Section>
                <KeyValueList aria-label={receiptText('factsTitle')} items={factsOf(receipt)} />
              </Card.Section>
            </Card>
            <AllocationCard
              owner={{ receiptId: receipt.id }}
              openCents={receipt.openCents}
              number={receipt.number}
            />
            <Card title={receiptText('timelineTitle')}>
              <Card.Section>
                <ActivityTimeline
                  entityType="receipt"
                  entityId={receipt.id}
                  empty={{
                    title: receiptText('timelineEmptyTitle'),
                    description: receiptText('timelineEmptyText'),
                  }}
                />
              </Card.Section>
            </Card>
            <Card title={receiptText('sectionItems')} meta={receiptText('itemsLocked')}>
              <Card.Section>
                <LineItemTable
                  columns="receipt"
                  readOnly
                  items={rowsOf(receipt)}
                  total={{ label: receiptText('itemsTotal'), cents: receipt.grossCents }}
                />
              </Card.Section>
            </Card>
            <ReceiptAssetsCard receipt={receipt} />
          </>
        }
      />
      {cancelling ? (
        <CancelDialog
          receiptId={receipt.id}
          onClose={() => {
            setCancelling(false);
            returnFocus.restore();
          }}
          onCancelled={({ draft }) => {
            setCancelling(false);
            if (draft) {
              toast({ tone: 'positive', title: receiptText('cancelledReentered') });
              void navigate({ to: '/receipts/$receiptId', params: { receiptId: draft.id } });
            } else {
              toast({ tone: 'positive', title: receiptText('cancelled') });
            }
          }}
        />
      ) : null}
    </>
  );
}
