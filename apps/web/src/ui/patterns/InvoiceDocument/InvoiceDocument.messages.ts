// Fixed wording of the printed invoice – the same words, in the same order, as the PDF
// (`packages/pdf/src/text.ts`; read, not imported). R-KU-02: the § 19 sentence comes with the
// snapshot (`notices`), never from here.
import { createTranslator, defineMessages } from '../../../i18n/index.ts';

export const invoiceDocumentMessages = defineMessages({
  aria: '{title}, A4',
  invoice: 'Rechnung',
  cancellation: 'Stornorechnung',
  partial: 'Rechnungskorrektur',
  draft: 'Entwurf',
  titleDraft: '{kind} (Entwurf)',
  titleNumbered: '{kind} {number}',
  numberPending: 'noch nicht vergeben',
  number: 'Rechnungsnr.',
  correctionOf: 'zu Rechnung',
  correctionRef: 'zur Rechnung {number} vom {date}',
  reason: 'Grund: {reason}',
  date: 'Rechnungsdatum',
  serviceDate: 'Leistungsdatum',
  servicePeriod: 'Leistungszeitraum',
  customerNumber: 'Kundennr.',
  reference: 'Ihre Referenz',
  dueDate: 'Fällig am',
  customerVatId: 'Ihre USt-IdNr.',
  position: 'Pos.',
  name: 'Bezeichnung',
  quantity: 'Menge',
  unit: 'Einheit',
  unitPrice: 'Einzelpreis',
  discount: 'Rabatt',
  amount: 'Betrag',
  subtotal: 'Zwischensumme',
  totalDiscount: 'Gesamtrabatt',
  totalDiscountPercent: 'Gesamtrabatt ({share})',
  total: 'Gesamtbetrag',
  owner: 'Inh. {value}',
  taxNumber: 'Steuernr. {value}',
  vatId: 'USt-IdNr. {value}',
  phone: 'Tel. {value}',
  email: 'E-Mail {value}',
  website: 'Web {value}',
  iban: 'IBAN {value}',
  bic: 'BIC {value}',
  holder: 'Kontoinhaber {value}',
  // The offer sheet, as `packages/pdf/src/text.ts` prints it.
  offer: 'Angebot',
  offerNumber: 'Angebotsnr.',
  offerDate: 'Angebotsdatum',
  validUntil: 'Gültig bis',
});

export const invoiceDocumentText = createTranslator(invoiceDocumentMessages);
