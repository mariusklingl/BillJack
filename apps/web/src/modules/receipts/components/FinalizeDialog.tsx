// The last look before a receipt becomes final (R-BEL-03): the dialog saves the draft, asks the
// server for the check and lists what it found – blockers (with a way to the field) and notes
// (duplicate, date in the future, possible asset) – next to a summary. Confirming sends the
// revision of the check with an `Idempotency-Key` (one per dialog). The receipt is immutable
// afterwards; a mistake is corrected by cancelling and entering it again.
import type { Receipt, ReceiptCheckFinding, ReceiptPaymentMethod } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isApiError, useApiClient } from '../../../api/index.ts';
import {
  Banner,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogItem,
  DialogList,
  DialogSection,
  KeyValueList,
  Skeleton,
  formatDate,
  formatMoney,
} from '../../../ui/index.ts';
import { FinalizeRefused, finalizeReceipt, receiptCheckOptions } from '../api.ts';
import { duplicateIdOf, findingText } from '../check-messages.ts';
import { receiptText } from '../receipts.messages.ts';

export type FinalizeSummary = {
  counterparty: string;
  receiptDate: string | null;
  totalCents: number;
  itemCount: number;
  paymentMethod: ReceiptPaymentMethod;
  paidOn: string | null;
};

type Props = {
  receiptId: string;
  summary: FinalizeSummary;
  /** Saves the draft and answers whether the server has everything. */
  flush: () => Promise<boolean>;
  revision: () => number;
  /** Takes the person to the field of a finding; the dialog closes first. */
  onJump: (path: string | null) => void;
  /** The draft was changed elsewhere: read it again. */
  onReload: () => void;
  onClose: () => void;
  onFinalized: (receipt: Receipt) => void;
};

type Failure = 'stale' | 'generic' | 'changed' | null;

const newKey = (): string => crypto.randomUUID();

const PAYMENT_TEXT = {
  bank: 'dialogPaymentBank',
  cash: 'dialogPaymentCash',
  private: 'dialogPaymentPrivate',
} as const satisfies Record<ReceiptPaymentMethod, string>;

export function FinalizeDialog({
  receiptId,
  summary,
  flush,
  revision,
  onJump,
  onReload,
  onClose,
  onFinalized,
}: Props) {
  const client = useApiClient();
  const [saved, setSaved] = useState<'saving' | 'ok' | 'failed'>('saving');
  const [checkedRevision, setCheckedRevision] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>(null);
  const [refused, setRefused] = useState<readonly ReceiptCheckFinding[] | null>(null);
  // One key per dialog: a repeated request (double click, retry after a lost answer) returns the
  // same receipt. After a refusal the situation is new, so is the key.
  const idempotencyKey = useRef(newKey());

  useEffect(() => {
    let current = true;
    void flush().then((ok) => {
      if (!current) return;
      if (ok) {
        setCheckedRevision(revision());
        setSaved('ok');
      } else setSaved('failed');
    });
    return () => {
      current = false;
    };
    // The save happens once, when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const check = useQuery({
    ...receiptCheckOptions(client, receiptId, checkedRevision ?? 0),
    enabled: checkedRevision !== null,
    retry: false,
  });

  const findings = refused ?? check.data?.findings ?? [];
  const blockers = findings.filter((finding) => finding.severity === 'blocker');
  const infos = findings.filter((finding) => finding.severity === 'info');
  const ready =
    check.data !== undefined && blockers.length === 0 && refused === null && saved === 'ok';

  const confirm = async () => {
    if (!ready || checkedRevision === null) return;
    setBusy(true);
    setFailure(null);
    try {
      const receipt = await finalizeReceipt(
        client,
        receiptId,
        { revision: checkedRevision },
        idempotencyKey.current,
      );
      onFinalized(receipt);
    } catch (error) {
      if (error instanceof FinalizeRefused) {
        setRefused(error.findings);
        setFailure('changed');
        idempotencyKey.current = newKey();
      } else if (isApiError(error) && error.code === 'RECEIPT_DRAFT_STALE') {
        setFailure('stale');
      } else {
        setFailure('generic');
      }
    } finally {
      setBusy(false);
    }
  };

  const keyed = useMemo(
    () => ({
      blockers: blockers.map((finding, index) => ({
        finding,
        key: `${finding.code}-${String(index)}`,
      })),
      infos: infos.map((finding, index) => ({ finding, key: `${finding.code}-${String(index)}` })),
    }),
    [blockers, infos],
  );

  const note =
    check.data !== undefined && blockers.length > 0 ? receiptText('dialogBlockedNote') : undefined;
  const payment = receiptText(PAYMENT_TEXT[summary.paymentMethod], {
    date: summary.paidOn ? formatDate(summary.paidOn) : '',
  });

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent
        busy={busy}
        title={receiptText('dialogTitle')}
        description={receiptText('dialogLead')}
        footer={
          <DialogFooter
            cancelLabel={receiptText('dialogCancel')}
            {...(note ? { note } : {})}
            confirm={{
              label: receiptText('dialogConfirm'),
              shortcut: '⌘↵',
              loading: busy,
              disabled: !ready,
              onClick: () => {
                void confirm();
              },
            }}
          />
        }
      >
        <div className="flex flex-col gap-4">
          {saved === 'saving' || (saved === 'ok' && check.isPending) ? (
            <div
              role="status"
              aria-label={receiptText('dialogChecking')}
              className="flex flex-col gap-2"
            >
              <Skeleton className="h-control w-full" />
              <Skeleton className="h-control w-full" />
              <span className="sr-only">{receiptText('dialogChecking')}</span>
            </div>
          ) : null}

          {saved === 'failed' ? (
            <Banner variant="inline" tone="critical" title={receiptText('dialogSaveFailed')} />
          ) : null}

          {check.isError ? (
            <Banner
              variant="inline"
              tone="critical"
              title={receiptText('dialogCheckFailed')}
              action={
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    void check.refetch();
                  }}
                >
                  {receiptText('retry')}
                </Button>
              }
            />
          ) : null}

          {failure ? (
            <Banner
              variant="inline"
              tone={failure === 'changed' ? 'warning' : 'critical'}
              title={receiptText(
                failure === 'stale'
                  ? 'dialogFailedStale'
                  : failure === 'changed'
                    ? 'dialogFindingsChanged'
                    : 'dialogFailedGeneric',
              )}
              {...(failure === 'stale'
                ? {
                    action: (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          onClose();
                          onReload();
                        }}
                      >
                        {receiptText('staleReload')}
                      </Button>
                    ),
                  }
                : {})}
            />
          ) : null}

          {check.data !== undefined || refused !== null ? (
            <>
              <KeyValueList
                aria-label={receiptText('dialogSummary')}
                items={[
                  {
                    label: receiptText('dialogCounterparty'),
                    value: summary.counterparty || '–',
                  },
                  {
                    label: receiptText('dialogDate'),
                    value: summary.receiptDate ? formatDate(summary.receiptDate) : '–',
                  },
                  { label: receiptText('dialogTotal'), value: formatMoney(summary.totalCents) },
                  {
                    label: receiptText('dialogItems'),
                    value: receiptText('itemsCountText', { count: summary.itemCount }),
                  },
                  { label: receiptText('dialogPayment'), value: payment },
                ]}
              />

              {keyed.blockers.length > 0 ? (
                <DialogSection label={receiptText('checkBlockers')}>
                  <DialogList>
                    {keyed.blockers.map(({ finding, key }) => (
                      <DialogItem
                        key={key}
                        status="missing"
                        action={
                          finding.path ? (
                            <Button
                              variant="link"
                              size="sm"
                              onClick={() => {
                                onJump(finding.path);
                              }}
                            >
                              {receiptText('checkJump')}
                            </Button>
                          ) : undefined
                        }
                      >
                        {findingText(finding)}
                      </DialogItem>
                    ))}
                  </DialogList>
                </DialogSection>
              ) : null}

              {keyed.infos.length > 0 ? (
                <DialogSection label={receiptText('checkNotes')}>
                  <DialogList>
                    {keyed.infos.map(({ finding, key }) => {
                      const duplicate = duplicateIdOf(finding);
                      return (
                        <DialogItem key={key} status="info">
                          {findingText(finding)}
                          {duplicate ? (
                            <>
                              {' '}
                              <Link
                                to="/receipts/$receiptId"
                                params={{ receiptId: duplicate }}
                                className="text-link"
                              >
                                {receiptText('checkDuplicateOpen')}
                              </Link>
                            </>
                          ) : null}
                        </DialogItem>
                      );
                    })}
                  </DialogList>
                </DialogSection>
              ) : null}

              {blockers.length === 0 && refused === null ? (
                <p className="m-0 text-muted">{receiptText('allGood')}</p>
              ) : null}

              <p className="text-meta m-0 text-muted">{receiptText('dialogIrreversible')}</p>
            </>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
