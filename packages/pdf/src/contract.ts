// The renderer interface of BillJack's documents. Written before the invoices module; the invoices
// module builds against it (R-RE-03, R-RE-05), `render.ts` fulfils it.
import type {
  AssetRegister,
  DocumentLayout,
  DocumentSnapshot,
  EuerReport,
} from '@billjack/contracts';

/**
 * R-PAY-01: a GiroCode (EPC QR code) to print next to the total. `payload` is the finished text
 * of EPC069-12 (`buildEpcPayload` / `documentPaymentCode` of `packages/domain`); the renderer only
 * draws it and never builds or changes it.
 */
export interface PaymentCode {
  payload: string;
}

/** Binary parts of a document that the caller loads beforehand – the renderer reads no files. */
export interface DocumentAssets {
  /** The logo of the sender as stored in the settings (SET-01); `null`: none. */
  logo: { bytes: Uint8Array; mime: 'image/png' | 'image/jpeg' } | null;
  /**
   * R-PAY-01: drawn next to the total when given. Left out or `null`: the document looks exactly
   * as without the feature. The caller builds it from the same `document` it renders.
   */
  paymentCode?: PaymentCode | null;
}

/**
 * Lays out a document as PDF (DIN 5008, form B) and returns its bytes.
 *
 * - Pure layout: every text and every amount comes from `document`; nothing is calculated,
 *   looked up or loaded here (R-GELD-03).
 * - Deterministic: the same input gives the same bytes – no clock, no random ids. The creation
 *   date in the file is the invoice date (00:00 UTC), for a draft without one 2000-01-01.
 * - A draft (`document.number === null`) is marked as a draft on every page.
 * - Throws when the document cannot be rendered; the caller then finalizes nothing (R-NUM-02).
 */
export type RenderInvoicePdf = (
  document: DocumentSnapshot,
  layout: DocumentLayout,
  assets?: DocumentAssets,
) => Promise<Uint8Array>;

/** What an offer as PDF needs. */
export interface OfferPdfInput {
  /**
   * The offer as a document: `invoiceDate` is the offer date, `dueDate` and `paymentTermDays` are
   * `null`; `number === null` marks a draft.
   */
  readonly document: DocumentSnapshot;
  /** The last day the offer can be accepted; `null` only in a draft. */
  readonly validUntil: string | null;
}

/** Lays out an offer as PDF – pure layout and deterministic like `RenderInvoicePdf`. */
export type RenderOfferPdf = (
  input: OfferPdfInput,
  layout: DocumentLayout,
  assets?: Pick<DocumentAssets, 'logo'>,
) => Promise<Uint8Array>;

/** What a reminder or dunning letter as PDF needs. */
export interface DunningPdfInput {
  /**
   * Sender, recipient and placeholders of the letter in the shape of a document: `number` is the
   * number of the dunned invoice, `invoiceDate` the day of the letter; items, texts and amounts of
   * the document are not printed.
   */
  readonly document: DocumentSnapshot;
  /** The name of the level: "Zahlungserinnerung", "1. Mahnung". */
  readonly title: string;
  readonly invoiceDate: string | null;
  readonly dueDate: string;
  readonly paymentDeadline: string;
  /** The text of the letter, placeholders resolved. */
  readonly letterText: string;
  /** Entered by the person; nothing is calculated here (R-MAHN-01). */
  readonly openCents: number;
  readonly feeCents: number;
  readonly interestCents: number;
  readonly totalCents: number;
}

/**
 * Lays out a reminder or dunning letter: letterhead, address, info block (invoice number, day of
 * the letter, invoice date, due date, payment deadline), title, text, the amounts and – when given –
 * a GiroCode over the total. Pure layout and deterministic like `RenderInvoicePdf`.
 */
export type RenderDunningPdf = (
  input: DunningPdfInput,
  layout: DocumentLayout,
  assets?: DocumentAssets,
) => Promise<Uint8Array>;

/** What the EÜR as PDF needs (RPT-04). */
export interface EuerPdfInput {
  readonly report: EuerReport;
  /** The name of the business, as in the company profile; `''` when it is not set. */
  readonly companyName: string;
  /** The moment of the state shown (ISO instant): the closing, or the generation. */
  readonly asOf: string;
  /** `true`: the snapshot of a closed year (R-EUR-07). */
  readonly closed: boolean;
}

/**
 * Lays out the EÜR as PDF: the lines of the form with values, sums, Entnahmen and Einlagen, and
 * the note to compare the line numbers while the schema of the year is not checked. Pure layout
 * and deterministic like `RenderInvoicePdf` (the file's date is `asOf`).
 */
export type RenderEuerPdf = (input: EuerPdfInput) => Promise<Uint8Array>;

/** What the register of fixed assets as PDF needs (RCP-16). */
export interface AssetRegisterPdfInput {
  readonly register: AssetRegister;
  /** The name of the business, as in the company profile; `''` when it is not set. */
  readonly companyName: string;
  /** The moment of the state shown (ISO instant). */
  readonly asOf: string;
}

/**
 * Lays out the register of fixed assets of a year (Anlageverzeichnis, § 4 Abs. 3 Satz 5 EStG):
 * per asset the day of acquisition, costs, book value at the start, addition, depreciation,
 * disposal and book value at the end, with totals. Pure layout and deterministic (the file's
 * date is `asOf`).
 */
export type RenderAssetRegisterPdf = (input: AssetRegisterPdfInput) => Promise<Uint8Array>;
