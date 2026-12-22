// The file of a receipt: upload (a draft is made with it), replace, remove and deliver. The kernel
// decides what a file is (`files.store` with the allowed types, detected from the content, never
// from the name); the file is stored unchanged and found again by its SHA-256 (R-BEL-02).
//
// E-invoices (RCP-13, R-KU-05): an uploaded XML file, or the XML embedded in a PDF (ZUGFeRD /
// Factur-X), fills the new draft from its structured data – read by the same function as the
// inbox's attachments (`readEInvoiceFile`). It stays a draft: finalizing and allocating stay with
// a person, and no AI reads it on its own (source `e_invoice`, `ai/events.ts`). An XML file that
// is no readable e-invoice is refused; a PDF without a readable one is a plain receipt. The
// contact is set only when exactly one contact has the IBAN to pay to; the IBAN is never stored
// at the contact. Unlike the inbox there is no warning about changed bank details: an upload has
// no sender to compare with.
import {
  MAX_UPLOAD_BYTES,
  RECEIPT_UPLOAD_MIME_TYPES,
  type EInvoiceReadFinding,
  type Receipt,
  type ReceiptDirection,
  type ReceiptDraftContent,
  type ReceiptUploadResponse,
} from '@billjack/contracts';
import {
  readEInvoiceFile,
  receiptDraftFromEInvoice,
  type EInvoice,
} from '@billjack/domain/e-invoice';
import { AppError, fileResponse, files, notFound, type Ctx } from '../../kernel/index.ts';
import { findContactsByIban } from '../contacts/public.ts';
import { eInvoiceUnreadable, finalizedError } from './errors.ts';
import * as repo from './repo.ts';
import {
  createDraftWithFile,
  duplicatesOf,
  emptyContent,
  insertDraft,
  receiptOf,
  requireReceipt,
  requireRow,
} from './service.ts';

export interface Upload {
  readonly bytes: Uint8Array;
  readonly name: string;
}

/** Checks the size before the file is read into memory. */
export function assertSize(size: number): void {
  if (size > MAX_UPLOAD_BYTES) {
    throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'File too large', { maxBytes: MAX_UPLOAD_BYTES });
  }
}

type EInvoiceRead = NonNullable<ReceiptUploadResponse['eInvoice']>;

/**
 * Stores the file and reads the e-invoice in it. An XML file that is none is refused: the error
 * rolls the request back, so neither the file record nor a draft remains.
 */
async function storeFile(ctx: Ctx, upload: Upload) {
  const file = await files.store(ctx, {
    bytes: upload.bytes,
    originalName: upload.name,
    allowedMimeTypes: RECEIPT_UPLOAD_MIME_TYPES,
  });
  const reading = readEInvoiceFile(file.mime, upload.bytes);
  if (reading === 'unreadable') throw eInvoiceUnreadable();
  return { file, reading };
}

async function uploadResponse(
  ctx: Ctx,
  id: string,
  eInvoice: EInvoiceRead | null,
): Promise<ReceiptUploadResponse> {
  const row = await requireRow(ctx, id);
  return {
    receipt: await receiptOf(ctx, row),
    duplicates: await duplicatesOf(ctx, row),
    eInvoice,
  };
}

/** The contact the seller is, found by the IBAN to pay to – only when exactly one has it. */
async function contactOf(ctx: Ctx, invoice: EInvoice): Promise<string | null> {
  if (invoice.payeeIban === null) return null;
  const found = await findContactsByIban(ctx, invoice.payeeIban);
  const [only] = found;
  return found.length === 1 && only ? only.id : null;
}

/** A draft filled from the e-invoice; an empty one when its content cannot be saved as it is. */
async function draftFromEInvoice(
  ctx: Ctx,
  fileId: string,
  direction: ReceiptDirection,
  invoice: EInvoice,
): Promise<{ readonly receipt: Receipt; readonly findings: EInvoiceReadFinding[] }> {
  const draft = receiptDraftFromEInvoice(invoice, {
    direction,
    contactId: await contactOf(ctx, invoice),
  });
  const create = (content: ReceiptDraftContent | null) =>
    createDraftWithFile(ctx, { fileId, source: 'e_invoice', direction, content });
  try {
    return { receipt: await create(draft.content), findings: [...draft.findings] };
  } catch (error) {
    // The checks refuse before anything is written, so the request can go on.
    if (!(error instanceof AppError) || error.code !== 'VALIDATION_FAILED') throw error;
    return {
      receipt: await create(null),
      findings: [...new Set<EInvoiceReadFinding>([...draft.findings, 'unreadable'])],
    };
  }
}

/**
 * `POST /receipts/upload` – a draft with the file, and the receipts with the same file. An
 * e-invoice fills the draft (RCP-13); an XML file that is none → `RECEIPT_E_INVOICE_UNREADABLE`.
 */
export async function uploadReceipt(
  ctx: Ctx,
  upload: Upload,
  direction: ReceiptDirection,
): Promise<ReceiptUploadResponse> {
  assertSize(upload.bytes.length);
  const { file, reading } = await storeFile(ctx, upload);
  if (reading === null) {
    const id = await insertDraft(ctx, emptyContent(direction, null), {
      source: 'upload',
      file: { id: file.id, sha256: file.sha256 },
    });
    return uploadResponse(ctx, id, null);
  }
  const { receipt, findings } = await draftFromEInvoice(ctx, file.id, direction, reading.invoice);
  return uploadResponse(ctx, receipt.id, {
    syntax: reading.invoice.syntax,
    embedded: reading.embedded,
    findings,
  });
}

/** `PUT /receipts/:id/file` – replaces the file of a draft; the content stays as it is. */
export async function replaceFile(
  ctx: Ctx,
  id: string,
  upload: Upload,
): Promise<ReceiptUploadResponse> {
  assertSize(upload.bytes.length);
  const row = await requireRow(ctx, id, { lock: true });
  if (row.finalizedAt !== null) throw finalizedError();
  // Only the file changes – an e-invoice fills nothing here; an XML file must still be one.
  const { file } = await storeFile(ctx, upload);
  await repo.updateReceipt(ctx, id, { fileId: file.id, fileSha256: file.sha256 });
  return uploadResponse(ctx, id, null);
}

/** `DELETE /receipts/:id/file` – takes the file off a draft; the stored file stays. */
export async function removeFile(ctx: Ctx, id: string): Promise<Receipt> {
  const row = await requireRow(ctx, id, { lock: true });
  if (row.finalizedAt !== null) throw finalizedError();
  await repo.updateReceipt(ctx, id, { fileId: null, fileSha256: null });
  return requireReceipt(ctx, id);
}

/** `GET /receipts/:id/file` – only ever through the kernel's safe delivery. */
export async function fileOf(ctx: Ctx, id: string, download: boolean): Promise<Response> {
  const row = await requireRow(ctx, id);
  if (row.fileId === null) throw notFound('File');
  return fileResponse(await files.read(ctx, row.fileId), download ? 'attachment' : 'inline');
}
