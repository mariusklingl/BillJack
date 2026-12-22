// A reminder or dunning letter on the letterhead of the invoices: the same
// sender, address field, info block and footer; instead of the item table the letter text and the
// amounts – what is open, the fee and interest the person entered, and the total – with the
// GiroCode next to it when given. Nothing is calculated here (R-MAHN-01).
import { Document, Page, renderToBuffer } from '@react-pdf/renderer';
import type { DocumentLayout } from '@billjack/contracts';
import { formatMoney } from '@billjack/domain';
import { createElement, type ReactElement } from 'react';
import type { DunningPdfInput, PaymentCode, RenderDunningPdf } from './contract.ts';
import { baseText, text, view, type Style } from './elements.ts';
import { registerFonts } from './fonts.ts';
import { formatDate } from './format.ts';
import { BODY_START_MM, COLORS, MARGIN, mm, SIZES } from './geometry.ts';
import { prepareLogo } from './logo.ts';
import { addressField, infoBlock } from './parts/address.ts';
import { foldMarks, pageFooter, runningHeader } from './parts/chrome.ts';
import { letterhead } from './parts/letterhead.ts';
import { paymentCode as paymentCodeElement } from './parts/payment-code.ts';
import { TEXT } from './text.ts';

const HAIRLINE = 0.5;

function amountRow(label: string, cents: number, style: Style = {}): ReactElement {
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
    text({ style: { textAlign: 'right' } }, formatMoney(cents)),
  );
}

function amounts(input: DunningPdfInput, layout: DocumentLayout): ReactElement {
  const rows: ReactElement[] = [amountRow(TEXT.openAmount, input.openCents)];
  if (input.feeCents > 0) rows.push(amountRow(TEXT.fee, input.feeCents));
  if (input.interestCents > 0) rows.push(amountRow(TEXT.interest, input.interestCents));
  rows.push(
    amountRow(TEXT.amountDue, input.totalCents, {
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

function amountsWithCode(
  input: DunningPdfInput,
  layout: DocumentLayout,
  code: PaymentCode | null,
): ReactElement {
  if (code === null) return amounts(input, layout);
  return view(
    { style: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' } },
    view({ style: { marginTop: 8 } }, paymentCodeElement(code)),
    view({}, amounts(input, layout)),
  );
}

export const renderDunningPdf: RenderDunningPdf = async (input, layout, assets) => {
  if (!/^#[0-9a-fA-F]{6}$/.test(layout.accentColor)) {
    throw new Error('The accent colour must be a hex colour like #1f4a5c');
  }
  registerFonts();
  const { document } = input;
  const logo = prepareLogo(assets);
  const afterDate: Array<readonly [string, string]> = [];
  if (input.invoiceDate) afterDate.push([TEXT.date, formatDate(input.invoiceDate)]);
  afterDate.push([TEXT.dueSince, formatDate(input.dueDate)]);
  afterDate.push([TEXT.payBy, formatDate(input.paymentDeadline)]);
  const sheet = createElement(
    Document,
    {
      title: `${input.title} ${document.number ?? ''}`.trim(),
      author: document.issuer.name,
      creator: 'BillJack',
      producer: 'BillJack',
      language: 'de-DE',
      creationDate: new Date(`${document.invoiceDate ?? '2000-01-01'}T00:00:00.000Z`),
    },
    createElement(
      Page,
      {
        size: 'A4',
        style: {
          ...baseText,
          paddingTop: mm(MARGIN.topMm),
          paddingBottom: mm(MARGIN.bottomMm),
          paddingLeft: mm(MARGIN.leftMm),
          paddingRight: mm(MARGIN.rightMm),
        },
      },
      ...(layout.foldMarks ? foldMarks() : []),
      runningHeader(document, input.title),
      pageFooter(document, layout),
      letterhead(document, layout, logo),
      addressField(document, layout),
      infoBlock(
        // The info block shows no due date of the document; the letter names it itself.
        { ...document, invoiceDate: document.invoiceDate, dueDate: null, service: null },
        { number: TEXT.number, date: TEXT.letterDate, afterDate },
      ),
      view(
        {},
        view({ style: { height: mm(BODY_START_MM - MARGIN.topMm) } }),
        text(
          {
            style: {
              fontSize: SIZES.title,
              fontWeight: 600,
              color: layout.accentColor,
              marginBottom: 10,
            },
          },
          input.title,
        ),
        text({ style: { marginBottom: 10 } }, input.letterText),
        view({ wrap: false }, amountsWithCode(input, layout, assets?.paymentCode ?? null)),
      ),
    ),
  );
  const bytes = await renderToBuffer(sheet);
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
};
