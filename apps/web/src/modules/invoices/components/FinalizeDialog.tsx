// SCR-22: the last look before an invoice gets its number. The dialog saves the draft, asks the
// server for the check and lists what it found: blockers (with a way to the field), things to
// confirm (R-KU-04, R-KU-07, R-RE-08) and notes. Confirming sends the revision of the check and the
// acknowledgements with an `Idempotency-Key`. The invoice is final afterwards (R-RE-03).
import type { Invoice, InvoiceCheckFinding } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isApiError, useApiClient } from '../../../api/index.ts';
import {
  Banner,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogItem,
  DialogList,
  DialogSection,
  FormField,
  Input,
  Skeleton,
  formatMoney,
} from '../../../ui/index.ts';
import { FinalizeRefused, finalizeInvoice, invoiceCheckOptions } from '../api.ts';
import { findingText } from '../check-messages.ts';
import { invoiceText } from '../invoices.messages.ts';

type Props = {
  invoiceId: string;
  /** Saves the draft and answers whether the server has everything. */
  flush: () => Promise<boolean>;
  revision: () => number;
  /** Takes the person to the field of a finding; the dialog closes first. */
  onJump: (path: string | null) => void;
  onClose: () => void;
  onFinalized: (invoice: Invoice) => void;
};

type Failure = 'pdf' | 'stale' | 'generic' | 'changed' | null;

const newKey = (): string => crypto.randomUUID();

export function FinalizeDialog({
  invoiceId,
  flush,
  revision,
  onJump,
  onClose,
  onFinalized,
}: Props) {
  const client = useApiClient();
  const [saved, setSaved] = useState<'saving' | 'ok' | 'failed'>('saving');
  const [checkedRevision, setCheckedRevision] = useState<number | null>(null);
  const [thresholdAck, setThresholdAck] = useState(false);
  const [priorYearAck, setPriorYearAck] = useState(false);
  const [reason, setReason] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>(null);
  const [refused, setRefused] = useState<readonly InvoiceCheckFinding[] | null>(null);
  // One key per attempt to confirm: a repeated request (double click, retry after a lost answer)
  // returns the same invoice instead of a second number.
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
    ...invoiceCheckOptions(client, invoiceId, checkedRevision ?? 0),
    enabled: checkedRevision !== null,
    retry: false,
  });

  const findings = refused ?? check.data?.findings ?? [];
  const blockers = findings.filter((finding) => finding.severity === 'blocker');
  const confirms = findings.filter((finding) => finding.severity === 'confirm');
  const infos = findings.filter((finding) => finding.severity === 'info');
  const needsThreshold = confirms.some((finding) => finding.code === 'threshold_exceeded');
  const needsPriorYear = confirms.some((finding) => finding.code === 'prior_year_over_limit');
  const needsReason = confirms.some((finding) => finding.code === 'date_before_last_invoice');
  const reasonMissing = needsReason && reason.trim() === '';
  const ready =
    check.data !== undefined && blockers.length === 0 && refused === null && saved === 'ok';
  const pending =
    (needsThreshold && !thresholdAck) || (needsPriorYear && !priorYearAck) || reasonMissing;
  const threshold = check.data?.threshold ?? null;

  const confirm = async () => {
    setSubmitted(true);
    if (!ready || pending || checkedRevision === null) return;
    setBusy(true);
    setFailure(null);
    try {
      const invoice = await finalizeInvoice(
        client,
        invoiceId,
        {
          revision: checkedRevision,
          acknowledge: {
            thresholdExceeded: needsThreshold && thresholdAck,
            dateBeforeLastReason: needsReason ? reason.trim() : null,
            ...(needsPriorYear ? { priorYearOverLimit: priorYearAck } : {}),
          },
        },
        idempotencyKey.current,
      );
      onFinalized(invoice);
    } catch (error) {
      if (error instanceof FinalizeRefused) {
        setRefused(error.findings);
        setFailure('changed');
        idempotencyKey.current = newKey();
      } else if (isApiError(error) && error.code === 'INVOICE_PDF_FAILED') {
        setFailure('pdf');
      } else if (isApiError(error) && error.code === 'INVOICE_DRAFT_STALE') {
        setFailure('stale');
      } else {
        setFailure('generic');
      }
    } finally {
      setBusy(false);
    }
  };

  const items = useMemo(
    () => ({
      blockers: blockers.map((finding, index) => ({
        finding,
        key: `${finding.code}-${String(index)}`,
      })),
    }),
    [blockers],
  );

  const note = !ready
    ? check.data !== undefined && blockers.length > 0
      ? invoiceText('dialogBlockedNote')
      : undefined
    : pending && submitted
      ? needsThreshold && !thresholdAck
        ? invoiceText('dialogThresholdAck')
        : needsPriorYear && !priorYearAck
          ? invoiceText('dialogPriorYearAck')
          : invoiceText('dialogReasonRequired')
      : undefined;

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent
        busy={busy}
        title={invoiceText('dialogTitle')}
        description={invoiceText('dialogLead')}
        footer={
          <DialogFooter
            cancelLabel={invoiceText('dialogCancel')}
            {...(note ? { note } : {})}
            confirm={{
              label: invoiceText('dialogConfirm'),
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
              aria-label={invoiceText('dialogChecking')}
              className="flex flex-col gap-2"
            >
              <Skeleton className="h-control w-full" />
              <Skeleton className="h-control w-full" />
              <span className="sr-only">{invoiceText('dialogChecking')}</span>
            </div>
          ) : null}

          {saved === 'failed' ? (
            <Banner variant="inline" tone="critical" title={invoiceText('dialogSaveFailed')} />
          ) : null}

          {check.isError ? (
            <Banner
              variant="inline"
              tone="critical"
              title={invoiceText('dialogCheckFailed')}
              action={
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    void check.refetch();
                  }}
                >
                  {invoiceText('retry')}
                </Button>
              }
            />
          ) : null}

          {failure ? (
            <Banner
              variant="inline"
              tone={failure === 'changed' ? 'warning' : 'critical'}
              title={invoiceText(
                failure === 'pdf'
                  ? 'dialogFailedPdf'
                  : failure === 'stale'
                    ? 'dialogFailedStale'
                    : failure === 'changed'
                      ? 'dialogFindingsChanged'
                      : 'dialogFailedGeneric',
              )}
            />
          ) : null}

          {check.data !== undefined || refused !== null ? (
            <>
              {check.data ? (
                <p className="m-0">
                  <span className="text-muted">{invoiceText('dialogNumber')}: </span>
                  <strong className="text-strong tabular-nums">{check.data.numberPreview}</strong>
                </p>
              ) : null}

              {items.blockers.length > 0 ? (
                <DialogSection label={invoiceText('dialogBlockers')}>
                  <DialogList>
                    {items.blockers.map(({ finding, key }) => (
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
                              {invoiceText('dialogJump')}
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

              {confirms.length > 0 ? (
                <DialogSection label={invoiceText('dialogConfirms')}>
                  <DialogList>
                    {confirms.map((finding, index) => (
                      <DialogItem key={`${finding.code}-${String(index)}`} status="info">
                        {findingText(finding)}
                      </DialogItem>
                    ))}
                  </DialogList>
                  {needsThreshold ? (
                    <div className="flex flex-col gap-2">
                      {threshold ? (
                        <p className="text-meta m-0 text-muted">
                          {invoiceText('dialogThresholdSum', {
                            year: threshold.year,
                            received: formatMoney(threshold.receivedCents),
                            open: formatMoney(threshold.openCents),
                            invoice: formatMoney(threshold.thisInvoiceCents),
                            total: formatMoney(threshold.totalCents),
                            limit: formatMoney(threshold.limitCents),
                          })}
                        </p>
                      ) : null}
                      <Checkbox
                        label={invoiceText('dialogThresholdAck')}
                        checked={thresholdAck}
                        invalid={submitted && !thresholdAck}
                        onCheckedChange={setThresholdAck}
                      />
                    </div>
                  ) : null}
                  {needsPriorYear ? (
                    <Checkbox
                      label={invoiceText('dialogPriorYearAck')}
                      checked={priorYearAck}
                      invalid={submitted && !priorYearAck}
                      onCheckedChange={setPriorYearAck}
                    />
                  ) : null}
                  {needsReason ? (
                    <FormField
                      label={invoiceText('dialogReasonLabel')}
                      hint={invoiceText('dialogReasonHint')}
                      error={
                        submitted && reasonMissing ? invoiceText('dialogReasonRequired') : undefined
                      }
                    >
                      <Input
                        multiline
                        rows={2}
                        maxLength={500}
                        value={reason}
                        onChange={(event) => {
                          setReason(event.target.value);
                        }}
                      />
                    </FormField>
                  ) : null}
                </DialogSection>
              ) : null}

              {infos.length > 0 ? (
                <DialogSection label={invoiceText('dialogInfos')}>
                  <DialogList>
                    {infos.map((finding, index) => (
                      <DialogItem key={`${finding.code}-${String(index)}`} status="info">
                        {findingText(finding)}
                      </DialogItem>
                    ))}
                  </DialogList>
                </DialogSection>
              ) : null}

              {blockers.length === 0 && confirms.length === 0 && refused === null ? (
                <p className="m-0 text-muted">{invoiceText('dialogAllGood')}</p>
              ) : null}

              <p className="text-meta m-0 text-muted">{invoiceText('dialogIrreversible')}</p>
            </>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
