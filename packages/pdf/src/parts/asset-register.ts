// The register of fixed assets of a year as PDF (RCP-16, R-AFA-01 … R-AFA-03; Anlageverzeichnis
// nach § 4 Abs. 3 Satz 5 EStG, the basis of the Anlage AVEÜR). A4 landscape: one row per asset
// with costs, book value on 1 January, addition, depreciation, residual book value of a disposal
// and book value on 31 December, then the totals. Pure layout: every number comes from the
// register; nothing is calculated here except the sums printed in the register itself.
// Deterministic: the file's date is `asOf`.
import { createElement, type ReactElement } from 'react';
import { Document, Page, renderToBuffer } from '@react-pdf/renderer';
import type { AssetMethod, AssetRegisterRow } from '@billjack/contracts';
import { formatMoney } from '@billjack/domain';
import type { AssetRegisterPdfInput, RenderAssetRegisterPdf } from '../contract.ts';
import { baseText, text, view, type Style } from '../elements.ts';
import { registerFonts } from '../fonts.ts';
import { formatDate } from '../format.ts';
import { COLORS, mm, SIZES } from '../geometry.ts';

const REGISTER_TEXT = {
  title: (year: number) => `Anlageverzeichnis ${String(year)}`,
  subtitle: 'Verzeichnis der Anlagegüter (§ 4 Abs. 3 Satz 5 EStG) · Grundlage der Anlage AVEÜR',
  locked: (day: string) => `Stand ${day} · das Jahr ist abgeschlossen`,
  live: (day: string) => `Stand ${day} · vorläufig, das Jahr ist nicht abgeschlossen`,
  pending: (count: number, amount: string) =>
    `Noch nicht gebucht: Abschreibung von ${String(count)} ${
      count === 1 ? 'Anlagegut' : 'Anlagegütern'
    } über ${amount}.`,
  head: {
    name: 'Anlagegut',
    acquired: 'Anschaffung',
    cost: 'AK',
    start: 'Buchwert 01.01.',
    addition: 'Zugang',
    depreciation: 'AfA',
    disposal: 'Abgang (Restbuchwert)',
    end: 'Buchwert 31.12.',
  },
  method: {
    linear: (months: number | null) => `linear, ${String(months ?? 0)} Monate`,
    gwg: () => 'GWG, sofort abgeschrieben',
    one_year_digital: () => 'Computer/Software, 1 Jahr',
  } satisfies Record<AssetMethod, (months: number | null) => string>,
  privateShare: (amount: string) => `davon abzuschreiben ${amount}`,
  disposedOn: (day: string, proceeds: string) => `Abgang am ${day}, Erlös ${proceeds}`,
  total: 'Summe',
  none: 'Keine Anlagegüter in diesem Jahr.',
  footer: 'Erstellt mit BillJack · Abschreibung linear und monatsgenau (§ 7 Abs. 1 EStG)',
  page: (page: number, total: number) => `Seite ${String(page)} von ${String(total)}`,
} as const;

const COLUMN = mm(29);
const AMOUNTS = ['cost', 'start', 'addition', 'depreciation', 'disposal', 'end'] as const;

const cell = (style: Style, value: string, bold = false, muted = false): ReactElement =>
  text(
    {
      style: {
        ...style,
        fontWeight: bold ? 600 : 400,
        color: muted ? COLORS.muted : COLORS.text,
      },
    },
    value,
  );

function amountCells(values: Record<(typeof AMOUNTS)[number], string>, bold = false) {
  return AMOUNTS.map((key) => cell({ width: COLUMN, textAlign: 'right' }, values[key], bold));
}

function headRow(): ReactElement {
  const head = REGISTER_TEXT.head;
  return view(
    {
      fixed: true,
      style: {
        flexDirection: 'row',
        paddingBottom: 2,
        borderBottomWidth: 0.6,
        borderBottomColor: COLORS.line,
        color: COLORS.muted,
        fontSize: SIZES.small,
      },
    },
    cell({ flexGrow: 1, flexShrink: 1 }, head.name, false, true),
    cell({ width: mm(24) }, head.acquired, false, true),
    ...[head.cost, head.start, head.addition, head.depreciation, head.disposal, head.end].map(
      (label) => cell({ width: COLUMN, textAlign: 'right' }, label, false, true),
    ),
  );
}

function assetRow(row: AssetRegisterRow): ReactElement {
  const notes = [REGISTER_TEXT.method[row.method](row.usefulLifeMonths)];
  if (row.basisCents !== row.costCents) {
    notes.push(REGISTER_TEXT.privateShare(formatMoney(row.basisCents)));
  }
  if (row.disposedOn !== null) {
    notes.push(
      REGISTER_TEXT.disposedOn(formatDate(row.disposedOn), formatMoney(row.proceedsCents ?? 0)),
    );
  }
  return view(
    {
      wrap: false,
      style: {
        flexDirection: 'row',
        paddingVertical: 3,
        borderBottomWidth: 0.4,
        borderBottomColor: COLORS.line,
      },
    },
    view(
      { style: { flexGrow: 1, flexShrink: 1, paddingRight: mm(3) } },
      cell({}, row.name, true),
      cell(
        { fontSize: SIZES.small },
        [row.categoryName ?? '', ...notes].filter(Boolean).join(' · '),
        false,
        true,
      ),
    ),
    cell({ width: mm(24) }, formatDate(row.acquiredOn)),
    ...amountCells({
      cost: formatMoney(row.costCents),
      start: formatMoney(row.bookValueStartCents),
      addition: formatMoney(row.additionCents),
      depreciation: formatMoney(row.depreciationCents),
      disposal: formatMoney(row.disposalBookValueCents),
      end: formatMoney(row.bookValueEndCents),
    }),
  );
}

const dayOf = (instant: string): string => formatDate(instant.slice(0, 10));

function build(input: AssetRegisterPdfInput) {
  const { register } = input;
  const totals = register.totals;
  const costTotal = register.rows.reduce((sum, row) => sum + row.costCents, 0);
  const body: ReactElement[] =
    register.rows.length === 0
      ? [text({ style: { color: COLORS.muted, paddingVertical: 4 } }, REGISTER_TEXT.none)]
      : [
          ...register.rows.map(assetRow),
          view(
            {
              wrap: false,
              style: {
                flexDirection: 'row',
                paddingVertical: 3,
                borderTopWidth: 0.8,
                borderTopColor: COLORS.strong,
              },
            },
            cell({ flexGrow: 1, flexShrink: 1 }, REGISTER_TEXT.total, true),
            cell({ width: mm(24) }, ''),
            ...amountCells(
              {
                cost: formatMoney(costTotal),
                start: formatMoney(totals.bookValueStartCents),
                addition: formatMoney(totals.additionCents),
                depreciation: formatMoney(totals.depreciationCents),
                disposal: formatMoney(totals.disposalBookValueCents),
                end: formatMoney(totals.bookValueEndCents),
              },
              true,
            ),
          ),
        ];
  const notes: ReactElement[] = [];
  if (register.pending.assetCount > 0) {
    notes.push(
      text(
        {
          style: { marginTop: mm(5), padding: 6, borderWidth: 0.8, borderColor: COLORS.strong },
        },
        REGISTER_TEXT.pending(
          register.pending.assetCount,
          formatMoney(register.pending.amountCents),
        ),
      ),
    );
  }

  return createElement(
    Document,
    {
      title: REGISTER_TEXT.title(register.taxYear),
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
        orientation: 'landscape',
        style: {
          ...baseText,
          fontSize: SIZES.table,
          paddingTop: mm(15),
          paddingBottom: mm(20),
          paddingLeft: mm(15),
          paddingRight: mm(15),
        },
      },
      view(
        {
          fixed: true,
          style: {
            position: 'absolute',
            bottom: mm(8),
            left: mm(15),
            right: mm(15),
            flexDirection: 'row',
            justifyContent: 'space-between',
            fontSize: SIZES.small,
            color: COLORS.muted,
          },
        },
        text({}, REGISTER_TEXT.footer),
        text({
          render: ({ pageNumber, totalPages }) => REGISTER_TEXT.page(pageNumber, totalPages),
        }),
      ),
      ...(input.companyName === ''
        ? []
        : [text({ style: { fontSize: SIZES.total, fontWeight: 600 } }, input.companyName)]),
      text(
        { style: { fontSize: SIZES.title, fontWeight: 600, marginTop: mm(1) } },
        REGISTER_TEXT.title(register.taxYear),
      ),
      text({ style: { color: COLORS.muted, marginTop: mm(1) } }, REGISTER_TEXT.subtitle),
      text(
        { style: { color: COLORS.muted, marginBottom: mm(5) } },
        register.locked
          ? REGISTER_TEXT.locked(dayOf(input.asOf))
          : REGISTER_TEXT.live(dayOf(input.asOf)),
      ),
      headRow(),
      ...body,
      ...notes,
    ),
  );
}

export const renderAssetRegisterPdf: RenderAssetRegisterPdf = async (input) => {
  registerFonts();
  const bytes = await renderToBuffer(build(input));
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
};
