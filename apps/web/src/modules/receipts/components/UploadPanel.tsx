// The upload area of the list (SCR-30): a slim zone in the head, the list of files with the state
// of each one, a notice with a link for every file that exists already (R-BEL-02), and a hint for
// every e-invoice the draft was filled from, with what reading it noticed (RCP-13).
import type { ReceiptDuplicate } from '@billjack/contracts';
import { MAX_UPLOAD_BYTES } from '@billjack/contracts';
import { Link } from '@tanstack/react-router';
import {
  Banner,
  Button,
  UploadZone,
  formatBytes,
  formatDate,
  type UploadFile,
} from '../../../ui/index.ts';
import { eInvoiceNotice, RECEIPT_UPLOAD_ACCEPT, type EInvoiceReading } from '../e-invoice.ts';
import { receiptText } from '../receipts.messages.ts';
import type { QueueEntry, UploadQueue } from '../upload-queue.ts';

/**
 * Opens the file dialog (the key `U`, the button "Beleg hochladen"). Several files at once are the
 * normal case, so it is the input that accepts more than one (the page zone), not the compact one.
 * UI-CANDIDATE: `UploadZone variant="compact"` takes one file only; a `multiple` prop would let
 * the slim zone in the header do the whole job.
 */
export function openFilePicker(root: HTMLElement | null): void {
  root?.querySelector<HTMLInputElement>('input[type="file"][multiple]')?.click();
}

function zoneFileOf(entry: QueueEntry): UploadFile {
  const base = { id: entry.id, name: entry.name, size: entry.size };
  if (entry.state === 'done') {
    return { ...base, state: 'done', reason: receiptText('uploadDone') };
  }
  if (entry.state === 'rejected') {
    return { ...base, state: 'rejected', reason: entry.reason ?? receiptText('uploadFailed') };
  }
  return { ...base, state: 'uploading' };
}

function summaryOf(entries: readonly QueueEntry[]): string {
  const count = (state: QueueEntry['state']) =>
    entries.filter((entry) => entry.state === state).length;
  const duplicates = entries.filter((entry) => entry.duplicate !== undefined).length;
  const parts = [
    [count('done') - duplicates, 'uploadPartDone'],
    [duplicates, 'uploadPartDuplicate'],
    [count('uploading'), 'uploadPartRunning'],
    [count('waiting'), 'uploadPartWaiting'],
    [count('rejected'), 'uploadPartRejected'],
  ] as const;
  return [
    receiptText('uploadSummary', { count: entries.length }),
    parts
      .filter(([amount]) => amount > 0)
      .map(([amount, key]) => receiptText(key, { count: amount }))
      .join(', '),
  ]
    .filter(Boolean)
    .join(' · ');
}

export function duplicateName(duplicate: ReceiptDuplicate): string {
  const name = duplicate.counterpartyName ?? receiptText('noCounterparty');
  const rest = [
    duplicate.number,
    duplicate.receiptDate ? formatDate(duplicate.receiptDate) : null,
  ].filter(Boolean);
  return rest.length > 0 ? `${name} · ${rest.join(' · ')}` : name;
}

/** The line about what the zones take: PDF, pictures and e-invoices as XML. */
export const uploadHint = (): string =>
  receiptText('uploadHint', { size: formatBytes(MAX_UPLOAD_BYTES).replace(/^(\d+),0 /, '$1 ') });

type Props = {
  queue: UploadQueue;
  disabled?: boolean;
};

export function UploadPanel({ queue, disabled = false }: Props) {
  const duplicates = queue.entries.filter(
    (entry): entry is QueueEntry & { duplicate: ReceiptDuplicate } => entry.duplicate !== undefined,
  );
  const read = queue.entries.filter(
    (entry): entry is QueueEntry & { eInvoice: EInvoiceReading } => entry.eInvoice !== undefined,
  );
  return (
    <div className="flex flex-col gap-2">
      <UploadZone
        variant="compact"
        aria-label={receiptText('uploadZoneLabel')}
        accept={RECEIPT_UPLOAD_ACCEPT}
        hint={uploadHint()}
        maxSize={MAX_UPLOAD_BYTES}
        disabled={disabled}
        shortcut="U"
        files={queue.entries.map(zoneFileOf)}
        onFiles={(accepted, rejected) => {
          queue.add(accepted, rejected);
        }}
        onRemove={queue.remove}
      />
      {queue.entries.length > 0 ? (
        <div className="text-meta flex flex-wrap items-center justify-between gap-2 text-muted">
          <span role="status">{summaryOf(queue.entries)}</span>
          {queue.running ? null : (
            <Button variant="quiet" size="sm" onClick={queue.clear}>
              {receiptText('uploadClear')}
            </Button>
          )}
        </div>
      ) : null}
      {read.map((entry) => {
        const notice = eInvoiceNotice(entry.eInvoice);
        return (
          <Banner
            key={entry.id}
            variant="inline"
            tone={notice.tone}
            title={`${entry.name}: ${notice.title}`}
            action={
              entry.receiptId ? (
                <Button size="sm" variant="secondary" asChild>
                  <Link to="/receipts/$receiptId" params={{ receiptId: entry.receiptId }}>
                    {receiptText('uploadEInvoiceOpen')}
                  </Link>
                </Button>
              ) : undefined
            }
          >
            {notice.text}
          </Banner>
        );
      })}
      {duplicates.map((entry) => (
        <Banner
          key={entry.id}
          variant="inline"
          tone="warning"
          title={`${entry.name}: ${receiptText('uploadDuplicateLead')} ${receiptText('uploadDuplicateLink', { name: duplicateName(entry.duplicate) })}.`}
          action={
            <Button size="sm" variant="secondary" asChild>
              <Link to="/receipts/$receiptId" params={{ receiptId: entry.duplicate.receiptId }}>
                {receiptText('uploadDuplicateOpen')}
              </Link>
            </Button>
          }
        />
      ))}
    </div>
  );
}
