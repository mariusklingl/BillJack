// Lays out a `DocumentSnapshot` as PDF (DIN 5008, form B) with `@react-pdf/renderer`.
// Pure layout: nothing is calculated, looked up or loaded here. Deterministic: no clock, no random
// ids – the creation date of the file is the invoice date.
import { createElement } from 'react';
import { Document, Page, renderToBuffer } from '@react-pdf/renderer';
import type { DocumentLayout, DocumentSnapshot } from '@billjack/contracts';
import type { DocumentAssets, RenderInvoicePdf, RenderOfferPdf } from './contract.ts';
import { baseText } from './elements.ts';
import { registerFonts } from './fonts.ts';
import { MARGIN, mm } from './geometry.ts';
import { prepareLogo } from './logo.ts';
import { addressField, infoBlock, type InfoLabels } from './parts/address.ts';
import { body } from './parts/body.ts';
import { draftStamp, foldMarks, pageFooter, runningHeader } from './parts/chrome.ts';
import { letterhead } from './parts/letterhead.ts';
import { formatDate } from './format.ts';
import { documentTitle, offerTitle, TEXT } from './text.ts';

const DRAFT_DATE = '2000-01-01';

function creationDate(document: DocumentSnapshot): Date {
  return new Date(`${document.invoiceDate ?? DRAFT_DATE}T00:00:00.000Z`);
}

/** What differs between the sheets that share this layout: the title and the info block. */
interface Sheet {
  readonly title: string;
  readonly labels?: InfoLabels;
}

function build(
  document: DocumentSnapshot,
  layout: DocumentLayout,
  assets: DocumentAssets | undefined,
  sheet: Sheet = { title: documentTitle(document) },
) {
  if (!/^#[0-9a-fA-F]{6}$/.test(layout.accentColor)) {
    throw new Error('The accent colour must be a hex colour like #1f4a5c');
  }
  const logo = prepareLogo(assets);
  const draft = document.number === null;
  return createElement(
    Document,
    {
      title: sheet.title,
      author: document.issuer.name,
      creator: 'BillJack',
      producer: 'BillJack',
      language: 'de-DE',
      creationDate: creationDate(document),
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
      ...(draft ? draftStamp() : []),
      ...(layout.foldMarks ? foldMarks() : []),
      runningHeader(document, sheet.title),
      pageFooter(document, layout),
      letterhead(document, layout, logo),
      addressField(document, layout),
      infoBlock(document, sheet.labels),
      body(document, layout, assets?.paymentCode ?? null, sheet.title),
    ),
  );
}

export const renderInvoicePdf: RenderInvoicePdf = async (document, layout, assets) => {
  registerFonts();
  const bytes = await renderToBuffer(build(document, layout, assets));
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
};

/**
 * An offer on the same sheet as an invoice: title "Angebot", the offer number
 * and date, and the last valid day in the info block. The document carries no due date and no
 * payment code; everything else – items, totals, the small-business notice – is laid out as on
 * an invoice.
 */
export const renderOfferPdf: RenderOfferPdf = async (input, layout, assets) => {
  registerFonts();
  const { document, validUntil } = input;
  const sheet: Sheet = {
    title: offerTitle(document),
    labels: {
      number: TEXT.offerNumber,
      date: TEXT.offerDate,
      afterDate: validUntil === null ? [] : [[TEXT.validUntil, formatDate(validUntil)]],
    },
  };
  const bytes = await renderToBuffer(
    build(document, layout, { logo: assets?.logo ?? null }, sheet),
  );
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
};
