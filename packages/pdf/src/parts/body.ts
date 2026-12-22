// The text of the letter: title, subject, texts, the item table, the totals and the notices.
import type { ReactElement } from 'react';
import type { DocumentItem, DocumentLayout, DocumentSnapshot } from '@billjack/contracts';
import { formatMoney } from '@billjack/domain';
import type { PaymentCode } from '../contract.ts';
import { text, view, type Style } from '../elements.ts';
import { formatBasisPoints, formatDate, formatQuantity } from '../format.ts';
import { BODY_START_MM, COLORS, MARGIN, mm, SIZES } from '../geometry.ts';
import { documentTitle, TEXT } from '../text.ts';
import { paymentCode as paymentCodeElement } from './payment-code.ts';

const COLUMN_MM = { position: 10, quantity: 17, unit: 17, price: 26, discount: 17, amount: 28 };
const HAIRLINE = 0.5;

// An item up to this many (estimated) lines stays in one piece; a taller one may break across
// pages. The estimate is deliberately pessimistic (the name column holds 35–45 characters), so an
// item kept whole is always far below the height of a page and nothing can run off the sheet.
const UNBREAKABLE_LINE_LIMIT = 12;
const ESTIMATED_CHARS_PER_LINE = 30;

function lineEstimate(value: string | null): number {
  if (!value) return 0;
  return value
    .split('\n')
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / ESTIMATED_CHARS_PER_LINE)), 0);
}

const itemLines = (item: DocumentItem): number =>
  lineEstimate(item.name) + lineEstimate(item.description);

const isBreakable = (item: DocumentItem): boolean => itemLines(item) > UNBREAKABLE_LINE_LIMIT;

/** Points an item needs before it may break, roughly (9 pt text, 12 pt per line, padding). */
function rowHeightEstimate(item: DocumentItem): number {
  return 12 * Math.min(itemLines(item), UNBREAKABLE_LINE_LIMIT) + 10;
}

function cell(style: Style, ...children: Array<ReactElement | string | null>): ReactElement {
  return view({ style }, ...children);
}

function headerRow(layout: DocumentLayout, withDiscount: boolean): ReactElement {
  const label = (value: string, align: 'left' | 'right' = 'right') =>
    text({ style: { textAlign: align } }, value);
  return view(
    {
      fixed: true,
      style: {
        flexDirection: 'row',
        paddingBottom: 3,
        marginBottom: 2,
        borderBottomWidth: 1,
        borderBottomColor: layout.accentColor,
        backgroundColor: '#ffffff',
        fontSize: SIZES.small + 0.5,
        fontWeight: 600,
        color: COLORS.muted,
      },
    },
    cell({ width: mm(COLUMN_MM.position) }, label(TEXT.position, 'left')),
    cell({ flex: 1, paddingRight: 6 }, label(TEXT.name, 'left')),
    cell({ width: mm(COLUMN_MM.quantity), paddingRight: 6 }, label(TEXT.quantity)),
    cell({ width: mm(COLUMN_MM.unit) }, label(TEXT.unit, 'left')),
    cell({ width: mm(COLUMN_MM.price) }, label(TEXT.unitPrice)),
    withDiscount ? cell({ width: mm(COLUMN_MM.discount) }, label(TEXT.discount)) : null,
    cell({ width: mm(COLUMN_MM.amount) }, label(TEXT.amount)),
  );
}

function discountLabel(item: DocumentItem): string {
  if (item.discount === null) return '';
  return item.discount.type === 'percent'
    ? formatBasisPoints(item.discount.basisPoints)
    : formatMoney(item.discountCents);
}

function itemRow(item: DocumentItem, withDiscount: boolean): ReactElement {
  const right: Style = { textAlign: 'right' };
  return view(
    {
      wrap: isBreakable(item),
      style: {
        flexDirection: 'row',
        paddingVertical: 4,
        borderBottomWidth: HAIRLINE,
        borderBottomColor: COLORS.line,
        fontSize: SIZES.table,
      },
    },
    cell({ width: mm(COLUMN_MM.position) }, text({}, String(item.position))),
    cell(
      { flex: 1, paddingRight: 6 },
      text({ style: { fontWeight: 600 } }, item.name),
      item.description
        ? text({ style: { color: COLORS.muted, fontSize: SIZES.table - 0.5 } }, item.description)
        : null,
    ),
    cell(
      { width: mm(COLUMN_MM.quantity), paddingRight: 6 },
      text({ style: right }, formatQuantity(item.quantityMilli)),
    ),
    cell({ width: mm(COLUMN_MM.unit) }, text({}, item.unit ?? '')),
    cell({ width: mm(COLUMN_MM.price) }, text({ style: right }, formatMoney(item.unitPriceCents))),
    withDiscount
      ? cell({ width: mm(COLUMN_MM.discount) }, text({ style: right }, discountLabel(item)))
      : null,
    cell({ width: mm(COLUMN_MM.amount) }, text({ style: right }, formatMoney(item.netCents))),
  );
}

function sumRow(label: string, value: string, style: Style = {}): ReactElement {
  return view(
    {
      style: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingVertical: 1.5,
        ...style,
      },
    },
    text({}, label),
    text({ style: { textAlign: 'right' } }, value),
  );
}

function totalsBlock(document: DocumentSnapshot, layout: DocumentLayout): ReactElement {
  if (document.taxCents !== 0) {
    // R-KU-02 prints no tax line; a document with tax would need one, and this layout has none yet.
    throw new Error('Documents with tax are not laid out yet (standard taxation is not available)');
  }
  const rows: ReactElement[] = [];
  if (document.totalDiscount !== null || document.totalDiscountCents !== 0) {
    rows.push(sumRow(TEXT.subtotal, formatMoney(document.subtotalCents)));
    const detail =
      document.totalDiscount?.type === 'percent'
        ? ` (${formatBasisPoints(document.totalDiscount.basisPoints)})`
        : '';
    rows.push(sumRow(`${TEXT.totalDiscount}${detail}`, formatMoney(document.totalDiscountCents)));
  }
  rows.push(
    sumRow(TEXT.total, formatMoney(document.grossCents), {
      marginTop: 3,
      paddingVertical: 3,
      borderTopWidth: HAIRLINE,
      borderTopColor: COLORS.strong,
      borderBottomWidth: 1.5,
      borderBottomColor: layout.accentColor,
      fontSize: SIZES.total,
      fontWeight: 600,
    }),
  );
  return view(
    { style: { alignSelf: 'flex-end', width: mm(80), marginTop: 8, fontSize: SIZES.table } },
    ...rows,
  );
}

/**
 * R-PAY-01: with a GiroCode, the code stands to the left of the total, both at the top of one row.
 * Without one, the total is laid out exactly as before.
 */
function totalsWithCode(
  document: DocumentSnapshot,
  layout: DocumentLayout,
  code: PaymentCode | null,
): ReactElement {
  if (code === null) return totalsBlock(document, layout);
  // The total keeps its own top margin; the code gets the same one, so both start on one line.
  return view(
    { style: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' } },
    view({ style: { marginTop: 8 } }, paymentCodeElement(code)),
    view({}, totalsBlock(document, layout)),
  );
}

export function body(
  document: DocumentSnapshot,
  layout: DocumentLayout,
  paymentCode: PaymentCode | null = null,
  title: string = documentTitle(document),
): ReactElement {
  const correction = document.correction;
  const withDiscount = document.items.some((item) => item.discount !== null);
  const firstItem = document.items[0];
  const last = document.items[document.items.length - 1];
  // The total never stands alone on a page: it stays with the last item – unless that item is
  // long enough to break across pages itself; then only total and notices stay together.
  const lastStaysWithTotal = last !== undefined && !isBreakable(last);
  const rows = (lastStaysWithTotal ? document.items.slice(0, -1) : document.items).map((item) =>
    itemRow(item, withDiscount),
  );
  const closing = view(
    { wrap: false },
    lastStaysWithTotal ? itemRow(last, withDiscount) : null,
    totalsWithCode(document, layout, paymentCode),
    document.notices.length > 0
      ? view(
          { style: { marginTop: 10 } },
          ...document.notices.map((notice) =>
            text({ style: { marginBottom: 3, fontSize: SIZES.table } }, notice),
          ),
        )
      : null,
  );
  const reference = correction
    ? [
        text(
          { style: { color: COLORS.muted, marginTop: 1 } },
          TEXT.correctionRef(correction.invoiceNumber, formatDate(correction.invoiceDate)),
        ),
        correction.reason
          ? text({ style: { color: COLORS.muted } }, `${TEXT.reason}: ${correction.reason}`)
          : null,
      ]
    : [];
  return view(
    {},
    // Keeps the text of the first page below the address field.
    view({ style: { height: mm(BODY_START_MM - MARGIN.topMm) } }),
    view(
      { style: { marginBottom: 10 } },
      text({ style: { fontSize: SIZES.title, fontWeight: 600, color: layout.accentColor } }, title),
      ...reference,
    ),
    document.subject
      ? text(
          { style: { fontWeight: 600, marginBottom: 8, fontSize: SIZES.body + 1 } },
          document.subject,
        )
      : null,
    document.headerText ? text({ style: { marginBottom: 10 } }, document.headerText) : null,
    // The table header never stands alone at the foot of a page: when the first item does not fit
    // below it, the marker (and with it the table) moves to the next page.
    view({ minPresenceAhead: firstItem ? rowHeightEstimate(firstItem) + 30 : 0 }),
    view({}, headerRow(layout, withDiscount), ...rows, closing),
    document.footerText ? text({ style: { marginTop: 14 } }, document.footerText) : null,
  );
}
