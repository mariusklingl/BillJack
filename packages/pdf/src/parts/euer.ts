// The EÜR as PDF (RPT-04, R-EUR-07): the lines of the official form with values, the sums, the
// Entnahmen and Einlagen (always, R-EUR-04), and – while the schema of the year is not checked –
// the note to compare the line numbers with the official form. Pure layout: every number comes
// from the report; nothing is calculated here. Deterministic: the file's date is `asOf`.
import { createElement, type ReactElement } from 'react';
import { Document, Page, renderToBuffer } from '@react-pdf/renderer';
import type { EuerLineResult } from '@billjack/contracts';
import { formatMoney } from '@billjack/domain';
import type { EuerPdfInput, RenderEuerPdf } from '../contract.ts';
import { baseText, text, view, type Style } from '../elements.ts';
import { registerFonts } from '../fonts.ts';
import { formatDate } from '../format.ts';
import { COLORS, MARGIN, mm, SIZES } from '../geometry.ts';

const EUER_TEXT = {
  title: (year: number) => `Einnahmenüberschussrechnung ${String(year)}`,
  period: (from: string, to: string) => `Zeitraum ${formatDate(from)} – ${formatDate(to)}`,
  closed: (day: string) => `Abgeschlossen am ${day} · Stand beim Abschluss, unveränderlich`,
  live: (day: string) => `Stand ${day} · vorläufig, das Jahr ist nicht abgeschlossen`,
  unverified:
    'Die Zeilennummern dieses Jahres sind noch nicht mit dem amtlichen Vordruck abgeglichen. ' +
    'Vergleiche sie vor der Abgabe mit dem amtlichen Vordruck.',
  fallback: (year: number) => `Zeilen nach dem Vordruck ${String(year)}.`,
  sections: {
    income: '1 · Betriebseinnahmen',
    expense: '2 · Betriebsausgaben',
    result: '3 · Gewinnermittlung',
    private: '4 · Entnahmen und Einlagen',
  },
  head: { line: 'Zeile', code: 'Kz', label: 'Bezeichnung', amount: 'Betrag' },
  nonDeductible: 'davon nicht abziehbar',
  none: 'Keine Beträge.',
  unassigned: (amount: string, count: number) =>
    `Nicht zugeordnet: ${amount} aus ${String(count)} Buchung${count === 1 ? '' : 'en'} – ` +
    'die Kategorie hat keine Zeile im Vordruck dieses Jahres.',
  turnover: (amount: string) =>
    `Gesamtumsatz nach § 19 UStG (nicht die Betriebseinnahmen): ${amount}`,
  footer: 'Erstellt mit BillJack · Werte aus den Zuordnungen nach Zahlungsdatum (§ 11 EStG)',
  page: (page: number, total: number) => `Seite ${String(page)} von ${String(total)}`,
} as const;

const COLUMNS = { line: mm(14), code: mm(14), amount: mm(32) } as const;

const cell = (style: Style, value: string, bold = false): ReactElement =>
  text({ style: { ...style, fontWeight: bold ? 600 : 400 } }, value);

function row(
  values: { line: string; code: string; label: string; amount: string },
  options: { bold?: boolean; muted?: boolean; rule?: boolean } = {},
): ReactElement {
  return view(
    {
      wrap: false,
      style: {
        flexDirection: 'row',
        paddingVertical: 2.5,
        borderTopWidth: options.rule ? 0.8 : 0,
        borderTopColor: COLORS.strong,
        color: options.muted ? COLORS.muted : COLORS.text,
      },
    },
    cell({ width: COLUMNS.line }, values.line, options.bold),
    cell({ width: COLUMNS.code }, values.code, options.bold),
    cell({ flexGrow: 1, flexShrink: 1, paddingRight: mm(3) }, values.label, options.bold),
    cell({ width: COLUMNS.amount, textAlign: 'right' }, values.amount, options.bold),
  );
}

function headRow(): ReactElement {
  return view(
    {
      style: {
        flexDirection: 'row',
        paddingBottom: 2,
        borderBottomWidth: 0.6,
        borderBottomColor: COLORS.line,
        color: COLORS.muted,
        fontSize: SIZES.small,
      },
    },
    cell({ width: COLUMNS.line }, EUER_TEXT.head.line),
    cell({ width: COLUMNS.code }, EUER_TEXT.head.code),
    cell({ flexGrow: 1 }, EUER_TEXT.head.label),
    cell({ width: COLUMNS.amount, textAlign: 'right' }, EUER_TEXT.head.amount),
  );
}

function lineRows(line: EuerLineResult): ReactElement[] {
  const rows = [
    row(
      {
        line: String(line.lineNo),
        code: line.kennzahl ?? '',
        label: line.label,
        amount: formatMoney(line.valueCents),
      },
      { bold: line.kind === 'sum', muted: line.kind === 'memo', rule: line.kind === 'sum' },
    ),
  ];
  if (line.nonDeductibleCents !== 0) {
    rows.push(
      row(
        {
          line: '',
          code: line.nonDeductibleKennzahl ?? '',
          label: EUER_TEXT.nonDeductible,
          amount: formatMoney(line.nonDeductibleCents),
        },
        { muted: true },
      ),
    );
  }
  return rows;
}

function section(title: string, lines: readonly EuerLineResult[]): ReactElement {
  const shown = lines.filter(
    (line) =>
      line.kind === 'sum' ||
      line.section === 'private' ||
      line.valueCents !== 0 ||
      line.nonDeductibleCents !== 0,
  );
  return view(
    { style: { marginTop: mm(7) } },
    text({ style: { fontSize: SIZES.total, fontWeight: 600, marginBottom: mm(2) } }, title),
    headRow(),
    ...(shown.length === 0
      ? [text({ style: { color: COLORS.muted, paddingVertical: 3 } }, EUER_TEXT.none)]
      : shown.flatMap(lineRows)),
  );
}

const dayOf = (instant: string): string => formatDate(instant.slice(0, 10));

function build(input: EuerPdfInput) {
  const { report } = input;
  const bySection = (name: EuerLineResult['section']) =>
    report.lines.filter((line) => line.section === name);
  const notes: ReactElement[] = [];
  if (!report.schema.verified) {
    notes.push(
      text(
        {
          style: {
            marginTop: mm(4),
            padding: 6,
            borderWidth: 0.8,
            borderColor: COLORS.strong,
          },
        },
        report.schema.fallback
          ? `${EUER_TEXT.unverified} ${EUER_TEXT.fallback(report.schema.taxYear)}`
          : EUER_TEXT.unverified,
      ),
    );
  }
  const closing: ReactElement[] = [];
  if (report.unassigned.bookingCount > 0) {
    closing.push(
      text(
        { style: { marginTop: mm(6), fontWeight: 600 } },
        EUER_TEXT.unassigned(
          formatMoney(report.unassigned.amountCents),
          report.unassigned.bookingCount,
        ),
      ),
    );
  }
  if (report.period.kind === 'year') {
    closing.push(
      text(
        { style: { marginTop: mm(6), color: COLORS.muted } },
        EUER_TEXT.turnover(formatMoney(report.totalTurnoverCents)),
      ),
    );
  }

  return createElement(
    Document,
    {
      title: EUER_TEXT.title(report.taxYear),
      author: input.companyName === '' ? 'BillJack' : input.companyName,
      creator: 'BillJack',
      producer: 'BillJack',
      language: 'de-DE',
      creationDate: new Date(input.asOf),
    },
    createElement(
      Page,
      {
        size: 'A4',
        style: {
          ...baseText,
          paddingTop: mm(20),
          paddingBottom: mm(25),
          paddingLeft: mm(MARGIN.leftMm),
          paddingRight: mm(MARGIN.rightMm),
        },
      },
      view(
        {
          fixed: true,
          style: {
            position: 'absolute',
            bottom: mm(12),
            left: mm(MARGIN.leftMm),
            right: mm(MARGIN.rightMm),
            flexDirection: 'row',
            justifyContent: 'space-between',
            fontSize: SIZES.small,
            color: COLORS.muted,
          },
        },
        text({}, EUER_TEXT.footer),
        text({
          render: ({ pageNumber, totalPages }) => EUER_TEXT.page(pageNumber, totalPages),
        }),
      ),
      ...(input.companyName === ''
        ? []
        : [text({ style: { fontSize: SIZES.sender, fontWeight: 600 } }, input.companyName)]),
      text(
        { style: { fontSize: SIZES.title, fontWeight: 600, marginTop: mm(2) } },
        EUER_TEXT.title(report.taxYear),
      ),
      text(
        { style: { color: COLORS.muted, marginTop: mm(1) } },
        EUER_TEXT.period(report.period.from, report.period.to),
      ),
      text(
        { style: { color: COLORS.muted } },
        input.closed ? EUER_TEXT.closed(dayOf(input.asOf)) : EUER_TEXT.live(dayOf(input.asOf)),
      ),
      ...notes,
      section(EUER_TEXT.sections.income, bySection('income')),
      section(EUER_TEXT.sections.expense, bySection('expense')),
      section(EUER_TEXT.sections.result, bySection('result')),
      section(EUER_TEXT.sections.private, bySection('private')),
      ...closing,
    ),
  );
}

export const renderEuerPdf: RenderEuerPdf = async (input) => {
  registerFonts();
  const bytes = await renderToBuffer(build(input));
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
};
