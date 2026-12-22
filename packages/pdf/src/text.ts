// The fixed wording of the printed document. Everything else comes from the snapshot.
import type { DocumentSnapshot } from '@billjack/contracts';

export const TEXT = {
  invoice: 'Rechnung',
  cancellation: 'Stornorechnung',
  partial: 'Rechnungskorrektur',
  draft: 'Entwurf',
  correctionRef: (number: string, date: string) => `zur Rechnung ${number} vom ${date}`,
  reason: 'Grund',
  number: 'Rechnungsnr.',
  numberPending: 'noch nicht vergeben',
  correctionOf: 'zu Rechnung',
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
  total: 'Gesamtbetrag',
  owner: (name: string) => `Inh. ${name}`,
  taxNumber: (value: string) => `Steuernr. ${value}`,
  vatId: (value: string) => `USt-IdNr. ${value}`,
  phone: (value: string) => `Tel. ${value}`,
  email: (value: string) => `E-Mail ${value}`,
  website: (value: string) => `Web ${value}`,
  iban: (value: string) => `IBAN ${value}`,
  bic: (value: string) => `BIC ${value}`,
  holder: (value: string) => `Kontoinhaber ${value}`,
  page: (page: number, total: number) => `Seite ${page} von ${total}`,
  scanWithBankingApp: 'Mit der Banking-App scannen',
  offer: 'Angebot',
  offerNumber: 'Angebotsnr.',
  offerDate: 'Angebotsdatum',
  validUntil: 'Gültig bis',
  letterDate: 'Datum',
  dueSince: 'Fällig seit',
  payBy: 'Zahlbar bis',
  openAmount: 'Offener Betrag',
  fee: 'Gebühr',
  interest: 'Zinsen',
  amountDue: 'Zu zahlen',
} as const;

/** "Rechnung RE-1001", "Stornorechnung RE-1002", "Rechnung (Entwurf)". */
export function documentTitle(document: DocumentSnapshot): string {
  const kind =
    document.kind === 'invoice'
      ? TEXT.invoice
      : document.correction?.kind === 'cancellation'
        ? TEXT.cancellation
        : TEXT.partial;
  return document.number === null ? `${kind} (${TEXT.draft})` : `${kind} ${document.number}`;
}

/** "Angebot AN-1001", "Angebot (Entwurf)". */
export function offerTitle(document: DocumentSnapshot): string {
  return document.number === null
    ? `${TEXT.offer} (${TEXT.draft})`
    : `${TEXT.offer} ${document.number}`;
}
