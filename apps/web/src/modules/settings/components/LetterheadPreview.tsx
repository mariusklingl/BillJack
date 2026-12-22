import type { DocumentLayout, DocumentSnapshot, LayoutSettings } from '@billjack/contracts';
import { DocumentViewer, InvoiceDocument } from '../../../ui/index.ts';
import { layoutText } from '../layout.messages.ts';

// Invented example data (billjack.example) – the preview never shows real documents.
const EXAMPLE: DocumentSnapshot = {
  kind: 'invoice',
  number: 'RE-1001',
  correction: null,
  issuer: {
    name: 'Nordlicht Webstudio',
    nameAddition: 'Webdesign · Pflege · Hosting',
    owner: 'Jana Petersen',
    legalForm: null,
    addressLines: ['Beispielweg 1', '24103 Kiel'],
    country: 'DE',
    phone: null,
    email: 'kontakt@billjack.example',
    website: null,
    taxNumber: '12/345/67890',
    vatId: null,
    bank: {
      bankName: 'Musterbank',
      iban: 'DE89370400440532013000',
      bic: null,
      holder: 'Jana Petersen',
    },
    logoFileId: null,
    smallBusinessNotice: 'Steuerfreie Leistung nach § 19 Abs. 1 UStG (Kleinunternehmerregelung).',
  },
  recipient: {
    name: 'Berger Feinkost GmbH',
    contactPerson: 'Lena Berger',
    addressLines: ['Beispielstraße 3', '20095 Hamburg'],
    country: 'DE',
    vatId: null,
    number: 'K-1001',
  },
  invoiceDate: '2027-03-15',
  service: { start: '2027-03-01', end: '2027-03-31' },
  dueDate: '2027-03-29',
  paymentTermDays: 14,
  reference: null,
  subject: 'Wartung & Hosting März',
  headerText: 'vielen Dank für die Zusammenarbeit. Ich berechne folgende Leistungen:',
  footerText: 'Zahlbar bis zum 29.03.2027 ohne Abzug.',
  items: [
    {
      position: 1,
      name: 'Wartung & Hosting Basic',
      description: 'März 2027 · Updates, Sicherung, Hosting',
      quantityMilli: 1000,
      unit: 'Monat',
      unitPriceCents: 3999,
      discount: null,
      discountCents: 0,
      taxCode: 'KU19',
      taxRateBp: 0,
      netCents: 3999,
      taxCents: 0,
      grossCents: 3999,
    },
  ],
  subtotalCents: 3999,
  totalDiscount: null,
  totalDiscountCents: 0,
  netCents: 3999,
  taxCents: 0,
  grossCents: 3999,
  currency: 'EUR',
  taxMode: 'small_business',
  placeOfSupply: 'DE',
  notices: ['Steuerfreie Leistung nach § 19 Abs. 1 UStG (Kleinunternehmerregelung).'],
};

/** The letterhead as a sheet with example data. Logo position, colour, marks and footer follow. */
export function LetterheadPreview({ settings }: { settings: LayoutSettings }) {
  const layout: DocumentLayout = {
    logoPosition: settings.logoPosition,
    accentColor: settings.accentColor,
    font: settings.font,
    footerCompany: settings.footerCompany,
    footerContact: settings.footerContact,
    footerBank: settings.footerBank,
    returnAddressLine: settings.returnAddressLine,
    foldMarks: settings.foldMarks,
  };
  return (
    <DocumentViewer kind="live" label={layoutText('previewLabel')}>
      <InvoiceDocument document={EXAMPLE} layout={layout} />
    </DocumentViewer>
  );
}
