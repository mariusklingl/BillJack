// The e-invoice of a finalized invoice (INV-20): what is still missing, the
// button that writes the XRechnung once, and afterwards the download of the stored XML – with the
// honest note that it was checked without the official validator.
import type { EInvoiceMissingField } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { Download, FileCode } from 'lucide-react';
import { useApiClient, useCan } from '../../../api/index.ts';
import { Button, Card, formatDate, toast } from '../../../ui/index.ts';
import { eInvoiceStateOptions, eInvoiceXmlPath, useCreateEInvoice } from '../api.ts';
import { invoiceText } from '../invoices.messages.ts';

const MISSING_TEXT = {
  invoice_number: 'eInvoiceMissing_invoice_number',
  invoice_date: 'eInvoiceMissing_invoice_date',
  service_date: 'eInvoiceMissing_service_date',
  issuer_email: 'eInvoiceMissing_issuer_email',
  issuer_phone: 'eInvoiceMissing_issuer_phone',
  issuer_postcode: 'eInvoiceMissing_issuer_postcode',
  issuer_city: 'eInvoiceMissing_issuer_city',
  issuer_tax_id: 'eInvoiceMissing_issuer_tax_id',
  recipient_name: 'eInvoiceMissing_recipient_name',
  recipient_country: 'eInvoiceMissing_recipient_country',
  recipient_postcode: 'eInvoiceMissing_recipient_postcode',
  recipient_city: 'eInvoiceMissing_recipient_city',
  recipient_email: 'eInvoiceMissing_recipient_email',
} as const satisfies Record<EInvoiceMissingField, string>;

export function EInvoiceCard({ invoiceId }: { invoiceId: string }) {
  const client = useApiClient();
  const canWrite = useCan('write');
  const query = useQuery(eInvoiceStateOptions(client, invoiceId));
  const create = useCreateEInvoice(invoiceId);
  const state = query.data;
  if (!state) return null;

  const run = async () => {
    try {
      await create.mutateAsync();
      toast({ tone: 'positive', title: invoiceText('eInvoiceCreated') });
    } catch {
      toast({ tone: 'critical', title: invoiceText('eInvoiceCreateFailed') });
    }
  };

  return (
    <Card title={invoiceText('eInvoiceTitle')}>
      <Card.Section>
        <div className="text-meta flex flex-col gap-3">
          {state.eInvoice ? (
            <>
              <Button variant="secondary" icon={Download} asChild>
                <a href={eInvoiceXmlPath(client, invoiceId)} download>
                  {invoiceText('eInvoiceDownload')}
                </a>
              </Button>
              <p className="text-muted m-0">
                {invoiceText('eInvoiceStoredOn', {
                  date: formatDate(state.eInvoice.createdAt.slice(0, 10)),
                })}{' '}
                {invoiceText('eInvoiceNotValidated')}
              </p>
            </>
          ) : state.unsupported ? (
            <p className="text-muted m-0">{invoiceText('eInvoiceUnsupported')}</p>
          ) : state.missing.length > 0 ? (
            <>
              <p className="m-0">{invoiceText('eInvoiceMissingTitle')}</p>
              <ul aria-label={invoiceText('eInvoiceMissingTitle')} className="m-0 ps-5">
                {state.missing.map((field) => (
                  <li key={field}>{invoiceText(MISSING_TEXT[field])}</li>
                ))}
              </ul>
              <p className="text-muted m-0">{invoiceText('eInvoiceMissingFrozen')}</p>
            </>
          ) : (
            <>
              <p className="text-muted m-0">{invoiceText('eInvoiceLead')}</p>
              {canWrite ? (
                <Button
                  variant="secondary"
                  icon={FileCode}
                  loading={create.isPending}
                  onClick={() => {
                    void run();
                  }}
                >
                  {invoiceText('eInvoiceCreate')}
                </Button>
              ) : null}
              <p className="text-muted m-0">{invoiceText('eInvoiceNotValidated')}</p>
            </>
          )}
        </div>
      </Card.Section>
    </Card>
  );
}
