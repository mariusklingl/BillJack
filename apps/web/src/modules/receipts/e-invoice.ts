// E-invoices in the receipts module (RCP-13): the upload takes XML next to PDF and pictures, and
// what the server read from an e-invoice is shown as a hint with its findings. The texts of the
// findings live here once; the list "Eingang" takes them through `public.ts`.
import type { EInvoiceReadFinding, ReceiptUploadResponse } from '@billjack/contracts';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { RECEIPT_ACCEPT } from '../../ui/index.ts';
import { receiptText, type receiptMessages } from './receipts.messages.ts';

/** What the upload zones take; the server decides by the content in the end. */
export const RECEIPT_UPLOAD_ACCEPT: Record<string, string[]> = {
  ...RECEIPT_ACCEPT,
  'application/xml': ['.xml'],
  'text/xml': ['.xml'],
};

export type EInvoiceReading = NonNullable<ReceiptUploadResponse['eInvoice']>;

const FINDING: Record<EInvoiceReadFinding, keyof typeof receiptMessages> = {
  sums_inconsistent: 'eInvoiceFindingSums',
  foreign_currency: 'eInvoiceFindingCurrency',
  credit_note: 'eInvoiceFindingCreditNote',
  reverse_charge: 'eInvoiceFindingReverseCharge',
  unreadable: 'eInvoiceFindingUnreadable',
};

/** The words for what reading an e-invoice noticed. */
export function eInvoiceFindingText(finding: EInvoiceReadFinding): string {
  return receiptText(FINDING[finding]);
}

/** The hint after an upload: prefilled (or not, when its content could not be taken) and why. */
export function eInvoiceNotice(reading: EInvoiceReading): {
  readonly tone: 'info' | 'warning';
  readonly title: string;
  readonly text: string | null;
} {
  const unreadable = reading.findings.includes('unreadable');
  const rest = reading.findings.filter((finding) => finding !== 'unreadable');
  return {
    tone: reading.findings.length > 0 ? 'warning' : 'info',
    title: unreadable ? eInvoiceFindingText('unreadable') : receiptText('eInvoicePrefilled'),
    text: rest.length > 0 ? rest.map(eInvoiceFindingText).join(' ') : null,
  };
}

const readingKey = (receiptId: string) => ['receipt-e-invoice-reading', receiptId] as const;

/**
 * Keeps what the upload read for the editor the page opens next – in the memory of this tab only,
 * never stored. Nothing is kept for a plain file.
 */
export function rememberEInvoiceReading(
  queryClient: QueryClient,
  response: ReceiptUploadResponse,
): void {
  if (response.eInvoice) {
    queryClient.setQueryData(readingKey(response.receipt.id), response.eInvoice);
  }
}

/** What the upload of this draft read, while it is remembered; `null` otherwise. */
export function useEInvoiceReading(receiptId: string): EInvoiceReading | null {
  const query = useQuery<EInvoiceReading | null>({
    queryKey: readingKey(receiptId),
    queryFn: () => null,
    enabled: false,
    staleTime: Infinity,
  });
  return query.data ?? null;
}
