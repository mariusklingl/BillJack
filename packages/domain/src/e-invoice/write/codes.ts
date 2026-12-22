// Codes of the EN 16931 and of XRechnung used when writing an invoice (INV-20).
// Sources are named per code; what could not be checked against the primary source carries
// `VERIFY:`.
import type { TaxCode } from '@billjack/contracts';

/**
 * BT-24 Specification identifier of XRechnung 3.0 (KoSIT, "XRechnung – Specification" 3.0.x,
 * chapter "Spezifikationskennung").
 * VERIFY: since 3.0 the identifier reads `urn:xeinkauf.de:kosit:xrechnung_3.0`
 * (2.x: `urn:xoev-de:kosit:standard:xrechnung_2.3`) – check against the KoSIT release notes.
 */
export const XRECHNUNG_SPECIFICATION_ID =
  'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';

/** BT-23 Business process type (Peppol BIS Billing 3.0, used by XRechnung 3.0). */
export const BUSINESS_PROCESS_ID = 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0';

/** BT-3 Invoice type code (UNTDID 1001): 380 = commercial invoice (EN 16931-1, BT-3). */
export const INVOICE_TYPE_CODE = '380';

/**
 * BT-81 Payment means type code (UNTDID 4461): 58 = SEPA credit transfer; 1 = instrument not
 * defined, used when the sender has no bank account on the sheet (EN 16931-1, BT-81;
 * XRechnung BR-DE-1 requires the payment instructions as a group).
 * VERIFY: whether `1` without account passes the XRechnung rules (BR-DE-23 ff. cover 58/59 only).
 */
export const PAYMENT_MEANS_SEPA_TRANSFER = '58';
export const PAYMENT_MEANS_NOT_DEFINED = '1';

/** Scheme identifiers (EN 16931-1: BT-31 "VA", BT-32 "FC"; BT-34/BT-49 EAS code "EM" = e-mail). */
export const SCHEME_VAT_ID = 'VA';
export const SCHEME_TAX_NUMBER = 'FC';
export const SCHEME_EMAIL = 'EM';

/** Date format of `udt:DateTimeString` (UNTDID 2379): 102 = CCYYMMDD. */
export const DATE_FORMAT_102 = '102';

/**
 * Exemption reason (BT-120) for the small-business regime. Text:
 * "Kleinunternehmer gemäß § 19 Abs. 1 UStG".
 * VERIFY: no VATEX code is written – for § 19 UStG there is none of its own (secondary sources,
 * uncertain); the KoSIT validator decides whether category E with this text passes.
 */
export const SMALL_BUSINESS_EXEMPTION_REASON = 'Kleinunternehmer gemäß § 19 Abs. 1 UStG';

/**
 * Reverse charge exemption reason (BT-120) – BillJack writes `RC` only after leaving the
 * small-business regime. VERIFY: text and whether VATEX-EU-AE (BT-121) should be added.
 */
export const REVERSE_CHARGE_REASON = 'Steuerschuldnerschaft des Leistungsempfängers';

/** BT-97 / BT-139 reason of an allowance (BR-33, BR-42: a reason or a reason code is required). */
export const DISCOUNT_REASON = 'Rabatt';

/**
 * BT-118 / BT-151 VAT category code (UNTDID 5305 subset of EN 16931): S standard rate, Z zero
 * rated, E exempt, AE reverse charge.
 * VERIFY: `Z0` as category Z (zero rated goods) – BillJack does not use it in the small-business
 * regime; check before the change of regime.
 */
export const TAX_CATEGORY: Readonly<Record<TaxCode, 'S' | 'Z' | 'E' | 'AE'>> = {
  KU19: 'E',
  S19: 'S',
  S7: 'S',
  Z0: 'Z',
  RC: 'AE',
};

/**
 * BT-130 Unit of measure (UN/ECE Recommendation 20, with Rec. 21 codes allowed by EN 16931):
 * HUR hour, DAY day, WEE week, MON month, ANN year, MIN minute, H87 piece, LS lump sum,
 * KMT kilometre, KGM kilogram, MTR metre, C62 "one" (the fallback for anything not known).
 * The keys are the free labels of BillJack's units, lower case, without dots and spaces.
 */
const UNIT_CODES: Readonly<Record<string, string>> = {
  std: 'HUR',
  stunde: 'HUR',
  stunden: 'HUR',
  h: 'HUR',
  min: 'MIN',
  minute: 'MIN',
  minuten: 'MIN',
  tag: 'DAY',
  tage: 'DAY',
  woche: 'WEE',
  wochen: 'WEE',
  monat: 'MON',
  monate: 'MON',
  mon: 'MON',
  jahr: 'ANN',
  jahre: 'ANN',
  stk: 'H87',
  stück: 'H87',
  pauschal: 'LS',
  pauschale: 'LS',
  psch: 'LS',
  km: 'KMT',
  kg: 'KGM',
  m: 'MTR',
};

export const FALLBACK_UNIT_CODE = 'C62';

export function unitCodeOf(label: string | null): string {
  if (label === null) return FALLBACK_UNIT_CODE;
  const key = label.toLowerCase().replace(/[.\s]/g, '');
  return UNIT_CODES[key] ?? FALLBACK_UNIT_CODE;
}
