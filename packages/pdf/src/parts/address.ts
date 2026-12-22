// Address field (DIN 5008 form B) and the info block next to it.
import type { ReactElement } from 'react';
import type { DocumentLayout, DocumentSnapshot } from '@billjack/contracts';
import { text, view } from '../elements.ts';
import { formatDate, foreignCountryLine, present } from '../format.ts';
import {
  ADDRESS_FIELD,
  COLORS,
  INFO_BLOCK,
  mm,
  RETURN_ZONE_HEIGHT_MM,
  SIZES,
} from '../geometry.ts';
import { TEXT } from '../text.ts';

/** One line: sender, street, zip and city. */
function returnLine(document: DocumentSnapshot): string {
  const { issuer } = document;
  return present([issuer.name, ...issuer.addressLines]).join(' · ');
}

export function addressField(document: DocumentSnapshot, layout: DocumentLayout): ReactElement {
  const { recipient } = document;
  const lines = present([
    recipient.name,
    recipient.contactPerson,
    ...recipient.addressLines,
    foreignCountryLine(recipient.country),
  ]);
  return view(
    {
      style: {
        position: 'absolute',
        top: mm(ADDRESS_FIELD.topMm),
        left: mm(ADDRESS_FIELD.leftMm),
        width: mm(ADDRESS_FIELD.widthMm),
        height: mm(ADDRESS_FIELD.heightMm),
        paddingHorizontal: mm(ADDRESS_FIELD.insetMm),
        fontSize: SIZES.body,
      },
    },
    view(
      { style: { height: mm(RETURN_ZONE_HEIGHT_MM), justifyContent: 'flex-end' } },
      layout.returnAddressLine
        ? text(
            {
              style: {
                fontSize: SIZES.small,
                color: COLORS.muted,
                paddingBottom: 1,
                borderBottomWidth: 0.5,
                borderBottomColor: COLORS.line,
              },
              wrap: false,
            },
            returnLine(document),
          )
        : null,
    ),
    view(
      { style: { paddingTop: mm(1.5) } },
      ...lines.map((line, index) => text({ style: index === 0 ? { fontWeight: 600 } : {} }, line)),
    ),
  );
}

function servicePart(document: DocumentSnapshot): [string, string] | null {
  const { service } = document;
  if (service === null) return null;
  if ('date' in service) return [TEXT.serviceDate, formatDate(service.date)];
  return [TEXT.servicePeriod, `${formatDate(service.start)} – ${formatDate(service.end)}`];
}

/** What the info block calls number and date, and rows it adds after the date (offers: valid until). */
export interface InfoLabels {
  readonly number: string;
  readonly date: string;
  readonly afterDate: ReadonlyArray<readonly [string, string]>;
}

const INVOICE_LABELS: InfoLabels = { number: TEXT.number, date: TEXT.date, afterDate: [] };

export function infoBlock(
  document: DocumentSnapshot,
  labels: InfoLabels = INVOICE_LABELS,
): ReactElement {
  const rows: Array<[string, string, boolean?]> = [];
  rows.push(
    document.number === null
      ? [labels.number, TEXT.numberPending, true]
      : [labels.number, document.number],
  );
  if (document.correction) rows.push([TEXT.correctionOf, document.correction.invoiceNumber]);
  if (document.invoiceDate) rows.push([labels.date, formatDate(document.invoiceDate)]);
  for (const [label, value] of labels.afterDate) rows.push([label, value]);
  const service = servicePart(document);
  if (service) rows.push(service);
  if (document.recipient.number) rows.push([TEXT.customerNumber, document.recipient.number]);
  if (document.reference) rows.push([TEXT.reference, document.reference]);
  if (document.dueDate) rows.push([TEXT.dueDate, formatDate(document.dueDate)]);
  if (document.placeOfSupply === 'EU_B2B' && document.recipient.vatId) {
    rows.push([TEXT.customerVatId, document.recipient.vatId]);
  }
  return view(
    {
      style: {
        position: 'absolute',
        top: mm(INFO_BLOCK.topMm),
        left: mm(INFO_BLOCK.leftMm),
        width: mm(INFO_BLOCK.widthMm),
        fontSize: SIZES.info,
      },
    },
    ...rows.map(([label, value, pending]) =>
      view(
        { style: { flexDirection: 'row', marginBottom: 2 } },
        text({ style: { width: mm(27), color: COLORS.muted } }, label),
        text(
          { style: { flex: 1, ...(pending ? { fontStyle: 'italic', color: COLORS.muted } : {}) } },
          value,
        ),
      ),
    ),
  );
}
