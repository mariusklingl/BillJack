import type { DocumentLayout, DocumentSnapshot } from '@billjack/contracts';
import { useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { formatDate, formatMoney } from '../../format/index.ts';
import { cn } from '../../lib/cn.ts';
import {
  foreignCountryLine,
  formatBasisPoints,
  formatIban,
  formatQuantity,
  present,
} from './document-format.ts';
import { invoiceDocumentText } from './InvoiceDocument.messages.ts';

export type InvoiceDocumentProps = Omit<ComponentProps<'article'>, 'children' | 'style'> & {
  /** What the sheet shows: built by `buildDocumentSnapshot` (draft) or read from the invoice. */
  document: DocumentSnapshot;
  /** The letterhead: logo position, return line, fold marks, footer columns, accent colour. */
  layout: DocumentLayout;
  /** The logo of the sender; without it the company name stands in its place. */
  logoUrl?: string | undefined;
  /**
   * `offer`: the same sheet as an offer – title "Angebot", the offer's number
   * and date, and the last valid day instead of a due date.
   */
  variant?: 'invoice' | 'offer';
  /** The last valid day of an offer (`variant="offer"`). */
  validUntil?: string | null | undefined;
};

type Variant =
  { readonly kind: 'invoice' } | { readonly kind: 'offer'; readonly validUntil: string | null };

/** The width the sheet is designed for (`--size-paper-preview`): the text sizes are made for it. */
const DESIGN_WIDTH_PX = 560;

/**
 * The sheet is the image of an A4 page: in a frame narrower than its design width it is shown as
 * a whole, scaled down, never reflowed. Wider frames keep the sheet at the width of the frame.
 */
function FitToFrame({ children }: { readonly children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ scale: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const frameNode = frame.current;
    const sheetNode = sheet.current;
    if (!frameNode || !sheetNode) return;
    const measure = () => {
      const width = frameNode.clientWidth;
      if (width <= 0 || width >= DESIGN_WIDTH_PX) {
        setFit(null);
        return;
      }
      const scale = width / DESIGN_WIDTH_PX;
      setFit({ scale, height: sheetNode.offsetHeight * scale });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frameNode);
    observer.observe(sheetNode);
    return () => {
      observer.disconnect();
    };
  }, []);
  return (
    <div
      ref={frame}
      data-fit={fit ? 'scaled' : 'full'}
      style={{ '--fit-height': fit ? `${String(fit.height)}px` : 'auto' }}
      className={cn('w-full', fit && 'h-(--fit-height) overflow-hidden')}
    >
      <div
        ref={sheet}
        style={{ '--fit-scale': fit ? String(fit.scale) : '1' }}
        className={fit ? 'w-paper-preview origin-top-left scale-(--fit-scale)' : 'w-full'}
      >
        {children}
      </div>
    </div>
  );
}

const JUSTIFY = { left: 'justify-start', center: 'justify-center', right: 'justify-end' } as const;

/** "Rechnung RE-1001", "Stornorechnung RE-1002", "Rechnung (Entwurf)". */
function titleOf(document: DocumentSnapshot, variant: Variant): string {
  const kind = invoiceDocumentText(
    variant.kind === 'offer'
      ? 'offer'
      : document.kind === 'invoice'
        ? 'invoice'
        : document.correction?.kind === 'cancellation'
          ? 'cancellation'
          : 'partial',
  );
  return document.number === null
    ? invoiceDocumentText('titleDraft', { kind })
    : invoiceDocumentText('titleNumbered', { kind, number: document.number });
}

function infoRows(
  document: DocumentSnapshot,
  variant: Variant,
): { term: string; value: string; pending?: true }[] {
  const rows: { term: string; value: string; pending?: true }[] = [];
  const offer = variant.kind === 'offer';
  const numberTerm = invoiceDocumentText(offer ? 'offerNumber' : 'number');
  rows.push(
    document.number === null
      ? { term: numberTerm, value: invoiceDocumentText('numberPending'), pending: true }
      : { term: numberTerm, value: document.number },
  );
  if (document.correction) {
    rows.push({
      term: invoiceDocumentText('correctionOf'),
      value: document.correction.invoiceNumber,
    });
  }
  if (document.invoiceDate) {
    rows.push({
      term: invoiceDocumentText(offer ? 'offerDate' : 'date'),
      value: formatDate(document.invoiceDate),
    });
  }
  if (variant.kind === 'offer' && variant.validUntil) {
    rows.push({ term: invoiceDocumentText('validUntil'), value: formatDate(variant.validUntil) });
  }
  const { service } = document;
  if (service !== null) {
    rows.push(
      'date' in service
        ? { term: invoiceDocumentText('serviceDate'), value: formatDate(service.date) }
        : {
            term: invoiceDocumentText('servicePeriod'),
            value: `${formatDate(service.start)} – ${formatDate(service.end)}`,
          },
    );
  }
  if (document.recipient.number) {
    rows.push({ term: invoiceDocumentText('customerNumber'), value: document.recipient.number });
  }
  if (document.reference) {
    rows.push({ term: invoiceDocumentText('reference'), value: document.reference });
  }
  if (document.dueDate) {
    rows.push({ term: invoiceDocumentText('dueDate'), value: formatDate(document.dueDate) });
  }
  if (document.placeOfSupply === 'EU_B2B' && document.recipient.vatId) {
    rows.push({ term: invoiceDocumentText('customerVatId'), value: document.recipient.vatId });
  }
  return rows;
}

function footerColumns(document: DocumentSnapshot, layout: DocumentLayout): string[][] {
  const { issuer } = document;
  const columns: string[][] = [];
  if (layout.footerCompany) {
    columns.push(
      present([
        issuer.name,
        issuer.nameAddition,
        issuer.owner ? invoiceDocumentText('owner', { value: issuer.owner }) : null,
        ...issuer.addressLines,
        issuer.taxNumber ? invoiceDocumentText('taxNumber', { value: issuer.taxNumber }) : null,
        issuer.vatId ? invoiceDocumentText('vatId', { value: issuer.vatId }) : null,
      ]),
    );
  }
  if (layout.footerContact) {
    columns.push(
      present([
        issuer.phone ? invoiceDocumentText('phone', { value: issuer.phone }) : null,
        issuer.email ? invoiceDocumentText('email', { value: issuer.email }) : null,
        issuer.website ? invoiceDocumentText('website', { value: issuer.website }) : null,
      ]),
    );
  }
  if (layout.footerBank && issuer.bank) {
    columns.push(
      present([
        issuer.bank.bankName,
        invoiceDocumentText('iban', { value: formatIban(issuer.bank.iban) }),
        issuer.bank.bic ? invoiceDocumentText('bic', { value: issuer.bank.bic }) : null,
        invoiceDocumentText('holder', { value: issuer.bank.holder }),
      ]),
    );
  }
  return columns.filter((column) => column.length > 0);
}

// THEME-GAP: the design sets the sheet geometry in percent of the sheet width (DIN 5008 form B:
// margins 10/20/10/25 mm, address field 85 × 45 mm, info block from 125 mm). The theme has no such
// steps and arbitrary values are not allowed, so the paddings use the nearest scale steps. The
// fold marks stand at a third, the half (punch mark: exact) and two thirds of the height instead
// of 105, 148,5 and 210 mm.
/**
 * An invoice or correction as a sheet of paper (screen rendering). It shows the same details in
 * the same order as the PDF and calculates nothing: amounts, texts and notices come with the
 * `document`. R-KU-02: no tax word, no tax line. Uses only `doc-*` colours and text styles, so it
 * is white in both themes. A long document grows downwards – pages are the PDF's business.
 * Always inside a `DocumentViewer` page.
 */
export function InvoiceDocument({
  document,
  layout,
  logoUrl,
  variant: variantName = 'invoice',
  validUntil = null,
  className,
  ...rest
}: InvoiceDocumentProps) {
  const { issuer, recipient, correction } = document;
  const draft = document.number === null;
  const variant: Variant =
    variantName === 'offer' ? { kind: 'offer', validUntil } : { kind: 'invoice' };
  const title = titleOf(document, variant);
  const withDiscount = document.items.some((item) => item.discount !== null);
  const hasTotalDiscount = document.totalDiscount !== null || document.totalDiscountCents !== 0;
  const returnLine = present([issuer.name, ...issuer.addressLines]).join(' · ');
  const addressLines = present([
    recipient.name,
    recipient.contactPerson,
    ...recipient.addressLines,
    foreignCountryLine(recipient.country),
  ]);
  const columns = footerColumns(document, layout);
  const head = 'border-b-hairline border-doc-text pe-1.5 pb-1';
  const line = 'border-b-hairline border-doc-line py-1.5 pe-1.5 align-top';

  const marks: ReactNode = layout.foldMarks ? (
    <>
      {(['top-1/3', 'top-1/2', 'top-2/3'] as const).map((place) => (
        <span
          key={place}
          aria-hidden="true"
          data-mark="fold"
          className={cn(
            'absolute left-1 border-t-hairline border-doc-text-muted',
            place,
            place === 'top-1/2' ? 'w-3' : 'w-2',
          )}
        />
      ))}
    </>
  ) : null;

  return (
    <FitToFrame>
      <article
        {...rest}
        aria-label={invoiceDocumentText('aria', { title })}
        // The accent colour is user data; it reaches the sheet only through this custom property.
        style={{ '--color-doc-accent': layout.accentColor }}
        className={cn(
          'text-doc-body relative flex aspect-a4 w-full flex-col bg-doc-paper pt-5 pr-9 pb-5 pl-10 text-doc-text tabular-nums',
          className,
        )}
      >
        {marks}
        <header className={cn('flex items-start pb-6', JUSTIFY[layout.logoPosition])}>
          {logoUrl ? (
            <img src={logoUrl} alt={issuer.name} className="h-control w-auto" />
          ) : (
            <div
              className={cn(
                'flex flex-col gap-0.5',
                layout.logoPosition === 'center' && 'items-center',
                layout.logoPosition === 'right' && 'items-end',
              )}
            >
              <span className="text-doc-sender text-doc-accent">{issuer.name}</span>
              {issuer.nameAddition ? (
                <span className="text-doc-small text-doc-text-muted">{issuer.nameAddition}</span>
              ) : null}
            </div>
          )}
        </header>
        {draft ? (
          <span
            aria-hidden="true"
            className="text-doc-head border-hairline absolute top-5 right-9 border border-doc-line px-1 uppercase text-doc-text-muted"
          >
            {invoiceDocumentText('draft')}
          </span>
        ) : null}

        <div className="flex gap-6">
          <div className="min-w-0 flex-1">
            {layout.returnAddressLine ? (
              <p className="text-doc-small m-0 border-b-hairline border-doc-line pb-px whitespace-nowrap text-doc-text-muted">
                {returnLine}
              </p>
            ) : null}
            <address className="m-0 mt-5 text-doc-body not-italic">
              {addressLines.map((addressLine, index) => (
                <div
                  key={`${addressLine}-${String(index)}`}
                  className={cn(index === 0 && 'font-semibold')}
                >
                  {addressLine}
                </div>
              ))}
            </address>
          </div>
          <dl className="text-doc-info m-0 flex flex-1 flex-col">
            {infoRows(document, variant).map((row) => (
              <div key={row.term} className="grid grid-cols-2 gap-3">
                <dt className="text-doc-text-muted">{row.term}</dt>
                <dd className={cn('m-0', row.pending && 'italic text-doc-text-muted')}>
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="mt-5 mb-3 flex flex-col gap-3.5">
          <div>
            <h2 className="text-doc-subject m-0 text-doc-accent">{title}</h2>
            {correction ? (
              <>
                <p className="text-doc-info m-0 text-doc-text-muted">
                  {invoiceDocumentText('correctionRef', {
                    number: correction.invoiceNumber,
                    date: formatDate(correction.invoiceDate),
                  })}
                </p>
                {correction.reason ? (
                  <p className="text-doc-info m-0 text-doc-text-muted">
                    {invoiceDocumentText('reason', { reason: correction.reason })}
                  </p>
                ) : null}
              </>
            ) : null}
          </div>
          {document.subject ? <p className="text-doc-subject m-0">{document.subject}</p> : null}
          {document.headerText ? (
            <p className="m-0 whitespace-pre-line">{document.headerText}</p>
          ) : null}
          <table className="text-doc-table w-full table-fixed">
            <thead>
              <tr className="text-doc-head text-start text-doc-text-muted">
                <th scope="col" className={cn(head, 'w-8 text-start')}>
                  {invoiceDocumentText('position')}
                </th>
                <th scope="col" className={cn(head, 'text-start')}>
                  {invoiceDocumentText('name')}
                </th>
                <th scope="col" className={cn(head, 'w-12 text-end')}>
                  {invoiceDocumentText('quantity')}
                </th>
                <th scope="col" className={cn(head, 'w-12 text-start')}>
                  {invoiceDocumentText('unit')}
                </th>
                <th scope="col" className={cn(head, 'w-16 text-end')}>
                  {invoiceDocumentText('unitPrice')}
                </th>
                {withDiscount ? (
                  <th scope="col" className={cn(head, 'w-12 text-end')}>
                    {invoiceDocumentText('discount')}
                  </th>
                ) : null}
                <th scope="col" className={cn(head, 'w-16 pe-0 text-end')}>
                  {invoiceDocumentText('amount')}
                </th>
              </tr>
            </thead>
            <tbody>
              {document.items.map((item) => (
                <tr key={item.position}>
                  <td className={line}>{item.position}</td>
                  <td className={cn(line, 'wrap-anywhere')}>
                    <span className="font-semibold">{item.name}</span>
                    {item.description ? (
                      <span className="block whitespace-pre-line text-doc-text-muted">
                        {item.description}
                      </span>
                    ) : null}
                  </td>
                  <td className={cn(line, 'text-end whitespace-nowrap')}>
                    {formatQuantity(item.quantityMilli)}
                  </td>
                  <td className={line}>{item.unit ?? ''}</td>
                  <td className={cn(line, 'text-end whitespace-nowrap')}>
                    {formatMoney(item.unitPriceCents)}
                  </td>
                  {withDiscount ? (
                    <td className={cn(line, 'text-end whitespace-nowrap')}>
                      {item.discount === null
                        ? ''
                        : item.discount.type === 'percent'
                          ? formatBasisPoints(item.discount.basisPoints)
                          : formatMoney(item.discountCents)}
                    </td>
                  ) : null}
                  <td className={cn(line, 'pe-0 text-end whitespace-nowrap')}>
                    {formatMoney(item.netCents)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              {hasTotalDiscount ? (
                <>
                  <tr>
                    <th
                      scope="row"
                      colSpan={withDiscount ? 6 : 5}
                      className="py-1 text-start font-regular"
                    >
                      {invoiceDocumentText('subtotal')}
                    </th>
                    <td className="py-1 text-end whitespace-nowrap">
                      {formatMoney(document.subtotalCents)}
                    </td>
                  </tr>
                  <tr>
                    <th
                      scope="row"
                      colSpan={withDiscount ? 6 : 5}
                      className="py-1 text-start font-regular"
                    >
                      {document.totalDiscount?.type === 'percent'
                        ? invoiceDocumentText('totalDiscountPercent', {
                            share: formatBasisPoints(document.totalDiscount.basisPoints),
                          })
                        : invoiceDocumentText('totalDiscount')}
                    </th>
                    <td className="py-1 text-end whitespace-nowrap">
                      {formatMoney(document.totalDiscountCents)}
                    </td>
                  </tr>
                </>
              ) : null}
              <tr className="text-doc-total font-bold">
                <th
                  scope="row"
                  colSpan={withDiscount ? 6 : 5}
                  className="border-t-hairline border-b-total border-doc-text py-1.5 text-start"
                >
                  {invoiceDocumentText('total')}
                </th>
                <td className="border-t-hairline border-b-total border-doc-text py-1.5 text-end whitespace-nowrap">
                  {formatMoney(document.grossCents)}
                </td>
              </tr>
            </tfoot>
          </table>
          {document.notices.map((notice) => (
            <p key={notice} className="m-0">
              {notice}
            </p>
          ))}
          {document.footerText ? (
            <p className="m-0 whitespace-pre-line">{document.footerText}</p>
          ) : null}
        </div>

        {columns.length > 0 ? (
          <footer className="text-doc-small mt-auto flex gap-2.5 border-t-hairline border-doc-line pt-2 text-doc-text-muted">
            {columns.map((lines, column) => (
              <address key={column} className="m-0 flex-1 not-italic">
                {lines.map((footerLine, index) => (
                  <div key={`${footerLine}-${String(index)}`}>{footerLine}</div>
                ))}
              </address>
            ))}
          </footer>
        ) : null}
      </article>
    </FitToFrame>
  );
}
