// The start categories of every workspace (docs/business-rules.md §11) as data. Each points to a
// stable EÜR position (R-EUR-02), never to a line. The descriptions are factual hints for the
// picker – what belongs in, what does not – and no tax advice.
import type { CATEGORY_DETAIL_KEYS, CATEGORY_GROUPS, CategoryDirection } from '@billjack/contracts';

type CategoryGroup = (typeof CATEGORY_GROUPS)[number];
type CategoryDetailKey = (typeof CATEGORY_DETAIL_KEYS)[number];

export interface StartCategory {
  /** Stable key, unique per workspace. */
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly group: CategoryGroup;
  readonly direction: CategoryDirection;
  readonly euerPosition: string | null;
  /** The "thereof" position reported in addition (R-EUR-03). */
  readonly euerPositionMemo?: string;
  readonly requiredDetails?: readonly CategoryDetailKey[];
  /** May be booked on a bank line without a receipt. */
  readonly allowsDirect: boolean;
  readonly isRecurringDefault?: boolean;
}

export const START_CATEGORIES: readonly StartCategory[] = [
  {
    key: 'invoice_revenue',
    name: 'Umsätze aus Rechnungen',
    description:
      'Einnahmen aus deinen Ausgangsrechnungen; sie werden über die bezahlten Rechnungen erfasst. Auch eine Leistung, die bar oder sofort bezahlt wird, erfasst du über eine Rechnung – so zählt sie zum Gesamtumsatz der Kleinunternehmerregelung.',
    group: 'income',
    direction: 'income',
    euerPosition: 'euer.be.ku',
    allowsDirect: false,
  },
  {
    key: 'other_income',
    name: 'Sonstige Einnahmen',
    description:
      'Einnahmen, die kein Entgelt für eine Leistung an Kunden sind, zum Beispiel Cashback oder Erstattungen aus Vorjahren. Sie zählen zu den Betriebseinnahmen und werden zusätzlich als „davon nicht steuerbar“ ausgewiesen. Leistungen an Kunden gehören nicht hierher, sondern auf eine Rechnung.',
    group: 'income',
    direction: 'income',
    euerPosition: 'euer.be.ku',
    euerPositionMemo: 'euer.be.ku_nicht_steuerbar',
    allowsDirect: true,
  },
  {
    key: 'asset_sale',
    name: 'Verkauf von Anlagevermögen',
    description:
      'Erlös aus dem Verkauf eines Gegenstands, der als Anlagegut geführt wird, etwa ein Laptop oder Möbel. Leistungen für Kunden gehören nicht hierher.',
    group: 'income',
    direction: 'income',
    euerPosition: 'euer.be.anlagenabgang',
    allowsDirect: true,
  },
  {
    key: 'vat_refund',
    name: 'Umsatzsteuer-Erstattung vom Finanzamt',
    description:
      'Erstattungen von Umsatzsteuer durch das Finanzamt. Andere Zahlungen des Finanzamts gehören nicht hierher.',
    group: 'taxes',
    direction: 'income',
    euerPosition: 'euer.be.ust_erstattung',
    allowsDirect: true,
  },
  {
    key: 'external_services',
    name: 'Fremdleistungen',
    description:
      'Rechnungen von Dienstleistern und Freelancern, die du für deine Aufträge einkaufst. Eigene Software-Abos gehören in „Software, Abos & Lizenzen“.',
    group: 'services',
    direction: 'expense',
    euerPosition: 'euer.ba.fremdleistungen',
    allowsDirect: true,
  },
  {
    key: 'software_subscriptions',
    name: 'Software, Abos & Lizenzen',
    description:
      'Laufende Software-Abos, Lizenzen und Cloud-Dienste. Einmal gekaufte Software über 800 € netto gehört in „Abschreibung Software über 800 €“.',
    group: 'it',
    direction: 'expense',
    euerPosition: 'euer.ba.edv_laufend',
    allowsDirect: true,
    isRecurringDefault: true,
  },
  {
    key: 'hosting_domains',
    name: 'Hosting & Domains',
    description:
      'Webhosting, Server, Domains und Cloud-Speicher. Reine Software-Lizenzen gehören in „Software, Abos & Lizenzen“.',
    group: 'it',
    direction: 'expense',
    euerPosition: 'euer.ba.edv_laufend',
    allowsDirect: true,
    isRecurringDefault: true,
  },
  {
    key: 'phone_internet',
    name: 'Telefon & Internet',
    description:
      'Mobilfunk, Festnetz und Internetanschluss. Wird der Anschluss auch privat genutzt, zählt nur der betriebliche Anteil.',
    group: 'it',
    direction: 'expense',
    euerPosition: 'euer.ba.telekommunikation',
    allowsDirect: true,
    isRecurringDefault: true,
  },
  {
    key: 'rent_coworking',
    name: 'Miete, Coworking',
    description:
      'Miete für Büro, Coworking-Platz oder Tagesticket. Das häusliche Arbeitszimmer und die Homeoffice-Tagespauschale gehören nicht hierher.',
    group: 'office',
    direction: 'expense',
    euerPosition: 'euer.ba.miete_raum',
    allowsDirect: true,
    isRecurringDefault: true,
  },
  {
    key: 'home_office_flat',
    name: 'Homeoffice-Tagespauschale (Eigenbeleg)',
    description:
      'Pauschale für Tage, an denen du überwiegend zu Hause arbeitest; sie wird als Eigenbeleg mit der Zahl der Tage erfasst. An Tagen mit Coworking-Platz zählt sie nicht.',
    group: 'office',
    direction: 'expense',
    euerPosition: 'euer.ba.tagespauschale',
    requiredDetails: ['days'],
    allowsDirect: false,
  },
  {
    key: 'fees_insurance',
    name: 'Beiträge, Gebühren, Versicherungen',
    description:
      'Beiträge zu Kammern und Verbänden, Gebühren und betriebliche Versicherungen. Private Versicherungen gehören nicht hierher.',
    group: 'other',
    direction: 'expense',
    euerPosition: 'euer.ba.beitraege',
    allowsDirect: true,
  },
  {
    key: 'bank_fees',
    name: 'Kontoführung & Zahlungsdienste',
    description:
      'Kontoführungsgebühren und Gebühren von Zahlungsdiensten wie PayPal oder Stripe. Zinsen für Kredite gehören nicht hierher.',
    group: 'other',
    direction: 'expense',
    euerPosition: 'euer.ba.uebrige',
    allowsDirect: true,
    // Account fees are a typical case of the ten-day rule.
    isRecurringDefault: true,
  },
  {
    key: 'office_supplies',
    name: 'Bürobedarf, Porto, Fachliteratur',
    description:
      'Bürobedarf, Porto, Fachliteratur und Kleinteile bis 250 € netto. Größere Anschaffungen gehören zu den geringwertigen Wirtschaftsgütern oder zur Abschreibung.',
    group: 'office',
    direction: 'expense',
    euerPosition: 'euer.ba.arbeitsmittel',
    allowsDirect: true,
  },
  {
    key: 'marketing',
    name: 'Werbung & Marketing',
    description:
      'Anzeigen, Druck, Werbemittel und Messeauftritte. Geschenke und Bewirtung haben eigene Kategorien.',
    group: 'marketing',
    direction: 'expense',
    euerPosition: 'euer.ba.werbung',
    allowsDirect: true,
  },
  {
    key: 'training',
    name: 'Fortbildung',
    description: 'Kurse, Seminare, Konferenzen und Schulungen für deine berufliche Tätigkeit.',
    group: 'other',
    direction: 'expense',
    euerPosition: 'euer.ba.fortbildung',
    allowsDirect: true,
  },
  {
    key: 'legal_tax_advice',
    name: 'Rechts- und Steuerberatung, Buchführung',
    description:
      'Honorare für Rechts- und Steuerberatung sowie für Buchführung. Beiträge zu Verbänden gehören in „Beiträge, Gebühren, Versicherungen“.',
    group: 'advice',
    direction: 'expense',
    euerPosition: 'euer.ba.beratung',
    allowsDirect: true,
  },
  {
    key: 'travel_lodging',
    name: 'Reisekosten (Übernachtung, Nebenkosten)',
    description:
      'Übernachtungen und Reisenebenkosten auf Geschäftsreisen. Fahrtkosten und Verpflegung haben eigene Kategorien.',
    group: 'travel',
    direction: 'expense',
    euerPosition: 'euer.ba.reise_uebernachtung',
    allowsDirect: true,
  },
  {
    key: 'meal_allowance',
    name: 'Verpflegungsmehraufwand (Eigenbeleg)',
    description:
      'Pauschale für Verpflegungsmehraufwand bei Abwesenheit von deinem Betrieb; sie wird als Eigenbeleg mit der Zahl der Tage erfasst. Tatsächliche Restaurantrechnungen zählen nicht hierher.',
    group: 'travel',
    direction: 'expense',
    euerPosition: 'euer.ba.verpflegung',
    requiredDetails: ['days'],
    allowsDirect: false,
  },
  {
    key: 'travel_other',
    name: 'Fahrtkosten (ÖPNV, Bahn, Flug, Taxi)',
    description:
      'Bahn, Flug, ÖPNV, Taxi und Mietwagen für Geschäftsreisen. Fahrten mit dem eigenen Fahrzeug gehören in „Fahrten mit privatem Fahrzeug“.',
    group: 'travel',
    direction: 'expense',
    euerPosition: 'euer.ba.fahrt_sonstige',
    allowsDirect: true,
  },
  {
    key: 'private_vehicle_trips',
    name: 'Fahrten mit privatem Fahrzeug (Eigenbeleg, Kilometerpauschale)',
    description:
      'Betriebliche Fahrten mit dem eigenen Fahrzeug, abgerechnet über die Kilometerpauschale als Eigenbeleg mit Kilometern und Strecke. Tankbelege gehören nicht hierher.',
    group: 'travel',
    direction: 'expense',
    euerPosition: 'euer.ba.fahrt_privatkfz',
    requiredDetails: ['kilometers', 'route'],
    allowsDirect: false,
  },
  {
    key: 'hospitality',
    name: 'Bewirtung',
    description:
      'Bewirtung von Geschäftspartnern. Anlass, Teilnehmer und Ort sind Pflichtangaben, und ein Teil der Kosten ist nicht abziehbar. Eigene Mahlzeiten unterwegs gehören nicht hierher.',
    group: 'marketing',
    direction: 'expense',
    euerPosition: 'euer.ba.bewirtung',
    requiredDetails: ['occasion', 'participants', 'place'],
    allowsDirect: false,
  },
  {
    key: 'gifts',
    name: 'Geschenke',
    description:
      'Geschenke an Geschäftspartner. Der Empfänger ist Pflichtangabe, und je Empfänger und Jahr gilt eine Betragsgrenze.',
    group: 'marketing',
    direction: 'expense',
    euerPosition: 'euer.ba.geschenke',
    requiredDetails: ['recipient'],
    allowsDirect: false,
  },
  {
    key: 'low_value_assets',
    name: 'Geringwertige Wirtschaftsgüter',
    description:
      'Anschaffungen über 250 € bis 800 € netto, die im Jahr der Anschaffung voll als Ausgabe erfasst werden. Kleinteile bis 250 € gehören in „Bürobedarf, Porto, Fachliteratur“.',
    group: 'assets',
    direction: 'expense',
    euerPosition: 'euer.ba.gwg',
    allowsDirect: true,
  },
  {
    key: 'depreciation_movable',
    name: 'Abschreibung Hardware, Möbel',
    description:
      'Jährlicher Abschreibungsbetrag für Hardware und Möbel über 800 € netto. Er entsteht aus dem Anlagegut, nicht aus einer Zahlung.',
    group: 'assets',
    direction: 'expense',
    euerPosition: 'euer.ba.afa_beweglich',
    allowsDirect: false,
  },
  {
    key: 'depreciation_software',
    name: 'Abschreibung Software über 800 €',
    description:
      'Jährlicher Abschreibungsbetrag für einmal gekaufte Software über 800 € netto. Laufende Abos gehören in „Software, Abos & Lizenzen“.',
    group: 'assets',
    direction: 'expense',
    euerPosition: 'euer.ba.afa_immateriell',
    allowsDirect: false,
  },
  {
    key: 'vat_payment',
    name: 'Umsatzsteuer-Zahlung ans Finanzamt (§ 13b)',
    description:
      'Umsatzsteuer, die du selbst an das Finanzamt zahlst, etwa bei Leistungen aus dem Ausland nach § 13b. Einkommensteuer gehört nicht hierher, sondern in „Einkommensteuer / Vorauszahlung (privat)“.',
    group: 'taxes',
    direction: 'expense',
    euerPosition: 'euer.ba.ust_zahlung',
    allowsDirect: true,
  },
  {
    key: 'other_expenses',
    name: 'Sonstige Betriebsausgaben',
    description:
      'Nur die letzte Wahl, wenn keine andere Kategorie passt. Such zuerst eine genauere Kategorie oder lege eine eigene an.',
    group: 'other',
    direction: 'expense',
    euerPosition: 'euer.ba.uebrige',
    allowsDirect: true,
  },
  {
    key: 'private_withdrawal',
    name: 'Privatentnahme (auch private Steuern)',
    description:
      'Geld, das du vom Geschäftskonto für private Zwecke nimmst, auch private Steuern wie eine Einkommensteuer-Nachzahlung für ein abgelaufenes Jahr. Es mindert den Gewinn nicht. Vorauszahlungen laut Bescheid gehören in „Einkommensteuer / Vorauszahlung (privat)“ – nur dort zählen sie für die Vorauszahlungen.',
    group: 'private',
    direction: 'private_withdrawal',
    euerPosition: 'euer.privat.entnahmen',
    allowsDirect: true,
  },
  {
    // R-FRIST-02: the tax reserve reads what was paid from this category.
    // Existing workspaces got it from migration `tax_reserve_category` with the same values.
    key: 'income_tax_prepayment',
    name: 'Einkommensteuer / Vorauszahlung (privat)',
    description:
      'Die Einkommensteuer-Vorauszahlungen laut Bescheid – auch eine, die du erst nach dem Jahreswechsel bezahlst. Eine Nachzahlung für ein abgelaufenes Jahr gehört in „Privatentnahme (auch private Steuern)“, sonst gilt sie hier als Vorauszahlung. Eine Privatentnahme; sie mindert den Gewinn nicht.',
    group: 'private',
    direction: 'private_withdrawal',
    euerPosition: 'euer.privat.entnahmen',
    allowsDirect: true,
  },
  {
    key: 'private_deposit',
    name: 'Privateinlage',
    description:
      'Geld, das du aus privaten Mitteln in den Betrieb gibst, zum Beispiel privat bezahlte Betriebsausgaben.',
    group: 'private',
    direction: 'private_deposit',
    euerPosition: 'euer.privat.einlagen',
    allowsDirect: true,
  },
  {
    key: 'internal_transfer',
    name: 'Umbuchung zwischen eigenen Konten',
    description:
      'Geld, das zwischen deinen eigenen Konten oder der Barkasse hin- und hergeht. Hat keine Auswirkung auf die EÜR.',
    group: 'neutral',
    direction: 'neutral',
    euerPosition: null,
    allowsDirect: true,
  },
];
