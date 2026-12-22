// The German sentence for every finding of the check before finalizing (`INVOICE_CHECK_CODES`).
// A test makes sure no code is without a text. R-KU-08: these are words *about* tax in the
// interface; the invoice itself never carries them.
import type { CompanyRequirement, InvoiceCheckFinding } from '@billjack/contracts';
import { formatDate, formatMoney } from '../../ui/index.ts';
import { createTranslator, defineMessages } from '../../i18n/index.ts';

export const checkMessages = defineMessages({
  finding_company_incomplete: 'Dein Firmenprofil ist unvollständig: {missing}.',
  finding_tax_regime_not_supported:
    'Die Regelbesteuerung kann BillJack noch nicht abrechnen. Festschreiben geht nur mit der Kleinunternehmerregelung.',
  finding_contact_missing: 'Wähle einen Kontakt als Empfänger.',
  finding_recipient_name_missing: 'Der Empfänger braucht einen Namen.',
  finding_recipient_address_missing: 'Der Empfänger braucht eine Anschrift.',
  finding_recipient_country_missing:
    'Bei einer Leistung ins Ausland gehört das Land des Kunden auf die Rechnung.',
  finding_recipient_vat_id_missing:
    'Für eine Leistung an ein Unternehmen in der EU braucht die Rechnung die USt-IdNr. des Kunden.',
  finding_place_of_supply_mismatch: 'Das Land des Empfängers passt nicht zum Leistungsort.',
  finding_invoice_date_missing: 'Das Rechnungsdatum fehlt.',
  finding_service_date_missing: 'Gib ein Leistungsdatum oder einen Leistungszeitraum an.',
  finding_service_period_invalid:
    'Der Leistungszeitraum passt nicht: Er braucht Anfang und Ende, das Ende darf nicht vor dem Anfang liegen, und Datum und Zeitraum gibt es nicht zusammen.',
  finding_payment_term_missing: 'Das Zahlungsziel fehlt.',
  finding_subject_missing: 'Der Betreff fehlt.',
  finding_items_missing: 'Die Rechnung braucht mindestens eine Position.',
  finding_item_name_missing: 'Position {n} hat keine Bezeichnung.',
  finding_item_quantity_invalid: 'Position {n}: Die Menge muss größer als 0 sein.',
  finding_discount_too_large:
    'Der Rabatt {where}ist größer als der Betrag, auf den er sich bezieht.',
  finding_total_negative: 'Der Gesamtbetrag darf nicht negativ sein.',
  finding_tax_statement_in_text:
    'Der Text enthält einen Steuerausweis („{excerpt}“). Als Kleinunternehmer weist du keine Steuer aus.',
  finding_unknown_placeholder:
    'Den Platzhalter {excerpt} kennt BillJack nicht – er würde so gedruckt.',
  finding_date_before_last_invoice: 'Das Rechnungsdatum liegt vor dem der letzten Rechnung{last}.',
  finding_threshold_exceeded:
    'Mit dieser Rechnung kann die Umsatzgrenze der Kleinunternehmerregelung überschritten werden, sobald die Rechnungen bezahlt sind. Der Umsatz, mit dem die Grenze überschritten wird, ist bereits umsatzsteuerpflichtig. Prüfe vor dem Festschreiben, ob für diese Rechnung schon Umsatzsteuer anfällt.',
  finding_threshold_near_80:
    'Bereits vereinnahmte Umsätze, offene Rechnungen und diese Rechnung erreichen zusammen 80 % der Umsatzgrenze der Kleinunternehmerregelung.',
  finding_threshold_near_95:
    'Bereits vereinnahmte Umsätze, offene Rechnungen und diese Rechnung erreichen zusammen 95 % der Umsatzgrenze der Kleinunternehmerregelung.',
  finding_prior_year_over_limit:
    'Dein Gesamtumsatz {year} lag mit {amount} über 25.000 €. Dann gilt die Kleinunternehmerregelung im laufenden Jahr nicht mehr (§ 19 Abs. 1 UStG), dein Steuerstatus sagt aber weiter Kleinunternehmer. Prüfe ihn unter Einstellungen → Steuerstatus.',
  finding_billing_email_missing:
    'Der Kontakt hat keine Rechnungs-E-Mail. Beim Senden fragt BillJack nach einer Adresse.',

  requirement_name: 'Firmenname',
  requirement_address: 'Anschrift',
  requirement_tax_id: 'Steuernummer oder USt-IdNr.',
  requirement_tax_status: 'Steuerstatus',
  lastInvoice: ' ({number} vom {date})',
  inPosition: 'in Position {n} ',
});

const t = createTranslator(checkMessages);

const REQUIREMENT_KEY = {
  name: 'requirement_name',
  address: 'requirement_address',
  tax_id: 'requirement_tax_id',
  tax_status: 'requirement_tax_status',
} as const satisfies Record<CompanyRequirement, string>;

export const requirementText = (requirement: CompanyRequirement): string =>
  t(REQUIREMENT_KEY[requirement]);

/** "items.2.name" → position 3, as people count. */
export function itemNumberOf(path: string | null): number | null {
  const match = /^items\.(\d+)\./.exec(path ?? '');
  return match?.[1] === undefined ? null : Number(match[1]) + 1;
}

/** The sentence for one finding; `code` + the details it carries. */
export function findingText(finding: InvoiceCheckFinding): string {
  const detail = finding.detail;
  const n = itemNumberOf(finding.path);
  switch (finding.code) {
    case 'company_incomplete':
      return t('finding_company_incomplete', {
        missing: (detail?.missing ?? []).map(requirementText).join(', '),
      });
    case 'item_name_missing':
    case 'item_quantity_invalid':
      return t(`finding_${finding.code}`, { n: n ?? '?' });
    case 'discount_too_large':
      return t('finding_discount_too_large', {
        where: n === null ? '' : t('inPosition', { n }),
      });
    case 'tax_statement_in_text':
    case 'unknown_placeholder':
      return t(`finding_${finding.code}`, { excerpt: detail?.excerpt ?? '' });
    case 'date_before_last_invoice':
      return t('finding_date_before_last_invoice', {
        last:
          detail?.lastInvoiceNumber && detail.lastInvoiceDate
            ? t('lastInvoice', {
                number: detail.lastInvoiceNumber,
                date: formatDate(detail.lastInvoiceDate),
              })
            : '',
      });
    case 'prior_year_over_limit':
      return t('finding_prior_year_over_limit', {
        year: detail?.year ?? '',
        amount: detail?.turnoverCents === undefined ? '' : formatMoney(detail.turnoverCents),
      });
    case 'threshold_near':
      return t(
        detail?.level === 'near_95' ? 'finding_threshold_near_95' : 'finding_threshold_near_80',
      );
    default:
      return t(`finding_${finding.code}`);
  }
}
