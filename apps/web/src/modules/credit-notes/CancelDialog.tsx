// SCR-25, COR-01: cancelling a finalized invoice. A reason is required; the dialog shows what
// will happen before anything is written – the open amount falls to 0, anything paid beyond it
// is owed back (R-KOR-05). Confirming creates and finalizes the cancellation in one call.
// An invoice taken over from another program may have no contact: then the dialog asks whom the
// cancellation is addressed to (R-KOR-01) – the invoice itself stays as it is.
import type { Invoice } from '@billjack/contracts';
import { correctionEffect } from '@billjack/domain';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useApiClient } from '../../api/index.ts';
import {
  Banner,
  Combobox,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogItem,
  DialogList,
  FormField,
  Input,
  formatMoney,
} from '../../ui/index.ts';
import { contactSearchOptions, refusalOf, useCancelInvoice, type Refusal } from './api.ts';
import { correctionText } from './corrections.messages.ts';
import { findingText } from './findings.ts';

export type CancelDialogProps = {
  readonly invoice: Pick<Invoice, 'id' | 'number' | 'grossCents' | 'openCents' | 'contactId'>;
  readonly onClose: () => void;
  readonly onCancelled: (correction: Invoice) => void;
};

export function CancelDialog({ invoice, onClose, onCancelled }: CancelDialogProps) {
  const cancel = useCancelInvoice();
  const [reason, setReason] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const missing = reason.trim() === '';
  // Only a taken-over invoice is finalized without a contact.
  const needsContact = invoice.contactId === null;
  const client = useApiClient();
  const [contactText, setContactText] = useState('');
  const [contactId, setContactId] = useState<string | null>(null);
  const contacts = useQuery(contactSearchOptions(client, contactText, needsContact));
  const contactMissing = needsContact && contactId === null;
  const effect =
    invoice.grossCents > 0
      ? correctionEffect({
          invoiceGrossCents: invoice.grossCents,
          invoiceOpenCents: invoice.openCents,
          creditedBeforeCents: 0,
          creditedCents: invoice.grossCents,
        })
      : null;

  const confirm = async () => {
    setSubmitted(true);
    if (missing || contactMissing || cancel.isPending) return;
    setRefusal(null);
    try {
      onCancelled(
        await cancel.mutateAsync({
          invoiceId: invoice.id,
          reason: reason.trim(),
          ...(needsContact && contactId !== null ? { contactId } : {}),
        }),
      );
    } catch (error) {
      setRefusal(refusalOf(error));
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !cancel.isPending && onClose()}>
      <DialogContent
        busy={cancel.isPending}
        tone="critical"
        title={correctionText('cancelTitle', { number: invoice.number ?? '' })}
        description={correctionText('cancelLead')}
        footer={
          <DialogFooter
            tone="critical"
            confirm={{
              label: correctionText('cancelConfirm'),
              loading: cancel.isPending,
              onClick: () => {
                void confirm();
              },
            }}
          />
        }
      >
        <div className="flex flex-col gap-4">
          <FormField
            label={correctionText('cancelReasonLabel')}
            hint={correctionText('cancelReasonHint')}
            error={submitted && missing ? correctionText('reasonRequired') : undefined}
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
          {needsContact ? (
            <FormField
              label={correctionText('cancelContactLabel')}
              hint={correctionText('cancelContactHint')}
              error={
                submitted && contactMissing ? correctionText('cancelContactRequired') : undefined
              }
            >
              <Combobox
                placeholder={correctionText('cancelContactPlaceholder')}
                options={(contacts.data?.items ?? []).map((contact) => ({
                  value: contact.id,
                  label: contact.displayName,
                  ...(contact.number ? { meta: contact.number } : {}),
                }))}
                value={contactId}
                loading={contacts.isFetching}
                emptyText={(query) => correctionText('cancelContactNoHit', { query })}
                onSearch={setContactText}
                onValueChange={setContactId}
              />
            </FormField>
          ) : null}
          {effect ? (
            <section aria-label={correctionText('effectTitle')} className="flex flex-col gap-1">
              <p className="m-0">
                {correctionText('effectOpen', {
                  before: formatMoney(effect.invoiceOpenBeforeCents),
                  after: formatMoney(effect.invoiceOpenAfterCents),
                })}
              </p>
              {effect.refundDueCents > 0 ? (
                <p className="m-0 font-semibold">
                  {correctionText('effectRefund', { amount: formatMoney(effect.refundDueCents) })}
                </p>
              ) : null}
            </section>
          ) : null}
          {refusal ? <RefusalBanner refusal={refusal} /> : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** What a refused cancellation or finalization says. */
export function RefusalBanner({ refusal }: { refusal: Refusal }) {
  switch (refusal.kind) {
    case 'findings':
      return (
        <div className="flex flex-col gap-2">
          <Banner variant="inline" tone="critical" title={correctionText('findingsTitle')} />
          <DialogList>
            {refusal.findings.map((finding, index) => (
              <DialogItem key={`${finding.code}-${String(index)}`} status="missing">
                {findingText(finding)}
              </DialogItem>
            ))}
          </DialogList>
        </div>
      );
    case 'total':
      return (
        <Banner
          variant="inline"
          tone="critical"
          title={correctionText('totalExceeded', {
            left: formatMoney(refusal.correctableCents),
            asked: formatMoney(refusal.creditedCents),
          })}
        />
      );
    case 'cancelled':
      return <Banner variant="inline" tone="critical" title={correctionText('invoiceCancelled')} />;
    case 'corrected':
      return <Banner variant="inline" tone="critical" title={correctionText('cancelCorrected')} />;
    case 'pdf':
      return <Banner variant="inline" tone="critical" title={correctionText('pdfFailed')} />;
    case 'stale':
      return <Banner variant="inline" tone="critical" title={correctionText('staleSave')} />;
    case 'other':
      return <Banner variant="inline" tone="critical" title={correctionText('cancelFailed')} />;
  }
}
