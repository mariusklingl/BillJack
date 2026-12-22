// A small, valid PDF (one page, standard fonts, no compression): an invented supplier invoice for
// the end-to-end journeys and the demo data – sender, recipient, a table of one to three lines, the
// total and a note on the VAT. The text stays readable in the bytes, which is what the AI stand-in
// of the end-to-end stack relies on.

function ascii(text: string): string {
  // Standard fonts know WinAnsi: umlauts become octal escapes, other characters outside ASCII are dropped.
  const octal: Record<string, string> = {
    ä: '\\344',
    ö: '\\366',
    ü: '\\374',
    Ä: '\\304',
    Ö: '\\326',
    Ü: '\\334',
    ß: '\\337',
    '€': '\\200',
    '§': '\\247',
    '·': '\\267',
  };
  return [...text]
    .map((char) => {
      if (char === '\\' || char === '(' || char === ')') return `\\${char}`;
      return octal[char] ?? (char.charCodeAt(0) < 127 ? char : '?');
    })
    .join('');
}

type Page = { content: string[] };

/** Width of a text in Helvetica, close enough to align amounts on the right. */
function width(text: string, size: number, bold = false): number {
  const narrow = new Set(['.', ',', ' ', ':', 'i', 'l', 'I', '|']);
  let units = 0;
  for (const char of text) units += narrow.has(char) ? 278 : /[A-Z]/.test(char) ? 680 : 556;
  return (units / 1000) * size * (bold ? 1.05 : 1);
}

function text(page: Page, value: string, x: number, y: number, size = 10, bold = false): void {
  page.content.push(
    `/${bold ? 'F2' : 'F1'} ${String(size)} Tf`,
    `1 0 0 1 ${x.toFixed(1)} ${String(y)} Tm`,
    `(${ascii(value)}) Tj`,
  );
}

function rightText(page: Page, value: string, right: number, y: number, size = 10, bold = false) {
  text(page, value, right - width(value, size, bold), y, size, bold);
}

function rule(page: Page, y: number, from = 56, to = 539, thickness = 0.6): void {
  page.content.push(`${String(from)} ${String(y)} ${String(to - from)} ${String(thickness)} re f`);
}

/** The bytes of a one-page PDF; `draw` writes the page content. */
function pdfOf(draw: (page: Page) => void): Buffer {
  const page: Page = { content: ['BT'] };
  draw(page);
  page.content.push('ET');
  const content = page.content.join('\n');
  return assemble(content);
}

function assemble(content: string): Buffer {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${String(Buffer.byteLength(content, 'latin1'))} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body, 'latin1'));
    body += `${String(index + 1)} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body, 'latin1');
  body += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

/** The bytes of a one-page PDF with the given lines of text, top to bottom. */
export function samplePdf(lines: readonly string[]): Buffer {
  return pdfOf((page) => {
    lines.forEach((line, index) => {
      text(page, line, 56, 780 - index * 14, 12);
    });
  });
}

export type SampleReceipt = {
  supplier: string;
  number: string;
  /** `YYYY-MM-DD` */
  date: string;
  grossCents: number;
  /** Name (or part of it) of the category the stand-in should choose. */
  category?: string;
  description?: string;
  /** Street and "ZIP city" of the supplier; invented ones are derived from the name by default. */
  address?: readonly [string, string];
  /** Recipient lines (name, street, "ZIP city"). */
  recipient?: readonly string[];
  /** Number of table lines, 1 to 3; the total is split over them. */
  lineCount?: 1 | 2 | 3;
};

function euro(cents: number): string {
  const whole = String(Math.floor(cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${whole},${String(cents % 100).padStart(2, '0')}`;
}

const STREETS = [
  'Hafenstraße 5',
  'Werftweg 12',
  'Kaiserallee 8',
  'Marktgasse 3',
  'Speicherstraße 21',
];
const CITIES = ['20457 Hamburg', '24103 Kiel', '23552 Lübeck', '28195 Bremen', '18055 Rostock'];

function inventedAddress(name: string): readonly [string, string] {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return [STREETS[hash % STREETS.length] ?? '', CITIES[(hash >>> 3) % CITIES.length] ?? ''];
}

const EXTRA_LINES = ['Einrichtung und Bereitstellung', 'Support-Pauschale'];

/** `2026-12-22` → `22.12.2026` */
const german = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

/**
 * A simple invoice of a supplier. The text runs "Rechnungsnummer: …", "Rechnungsdatum: …" and
 * "Gesamtbetrag: … EUR" and the sender in 16-point bold are what the AI stand-in of the
 * end-to-end stack reads.
 */
export function sampleReceiptPdf(receipt: SampleReceipt): Buffer {
  const [street, city] = receipt.address ?? inventedAddress(receipt.supplier);
  const recipient = receipt.recipient ?? ['Beispiel Empfänger', 'Musterweg 1', '12345 Musterstadt'];
  const count = receipt.lineCount ?? 1;
  const main = receipt.description ?? 'Leistung laut Beleg';
  // The first line carries the remainder, so the lines add up to the total.
  const shares = count === 1 ? [receipt.grossCents] : count === 2 ? [0.7, 0.3] : [0.6, 0.25, 0.15];
  const amounts =
    count === 1
      ? [receipt.grossCents]
      : shares.slice(1).map((share) => Math.round(receipt.grossCents * share));
  if (count > 1)
    amounts.unshift(receipt.grossCents - amounts.reduce((sum, cents) => sum + cents, 0));
  const rows = amounts.map((cents, index) => ({
    title: index === 0 ? main : (EXTRA_LINES[index - 1] ?? 'Weitere Leistung'),
    cents,
  }));
  return pdfOf((page) => {
    // sender (the AI stand-in reads this run: 16 pt bold at 56/780)
    text(page, receipt.supplier, 56, 780, 16, true);
    text(page, street, 56, 764, 9);
    text(page, city, 56, 752, 9);
    // recipient window
    text(page, `${receipt.supplier} · ${street} · ${city}`, 56, 700, 7);
    rule(page, 696, 56, 300, 0.4);
    recipient.forEach((line, index) => {
      text(page, line, 56, 680 - index * 13, 10);
    });
    // invoice data on the right
    text(page, `Rechnungsnummer: ${receipt.number}`, 360, 690, 10);
    text(page, `Rechnungsdatum: ${german(receipt.date)}`, 360, 676, 10);
    text(page, 'Zahlungsziel: 14 Tage', 360, 662, 10);
    if (receipt.category) text(page, `Kategorie: ${receipt.category}`, 360, 648, 10);
    text(page, 'Rechnung', 56, 590, 20, true);
    // table
    const top = 550;
    rule(page, top + 14, 56, 539, 0.8);
    text(page, 'Pos.', 60, top, 9, true);
    text(page, 'Bezeichnung', 96, top, 9, true);
    rightText(page, 'Menge', 370, top, 9, true);
    rightText(page, 'Einzelpreis', 450, top, 9, true);
    rightText(page, 'Betrag', 535, top, 9, true);
    rule(page, top - 6, 56, 539, 0.8);
    rows.forEach((row, index) => {
      const y = top - 24 - index * 20;
      text(page, String(index + 1), 60, y, 10);
      text(page, row.title, 96, y, 10);
      rightText(page, '1', 370, y, 10);
      rightText(page, `${euro(row.cents)} EUR`, 450, y, 10);
      rightText(page, `${euro(row.cents)} EUR`, 535, y, 10);
    });
    const end = top - 24 - rows.length * 20 + 8;
    rule(page, end, 56, 539, 0.4);
    // total
    const total = `Gesamtbetrag: ${euro(receipt.grossCents)} EUR`;
    rightText(page, total, 535, end - 22, 12, true);
    rule(page, end - 30, 330, 539, 0.8);
    // notes
    text(page, 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.', 56, end - 64, 9);
    text(
      page,
      'Bitte überweise den Betrag innerhalb von 14 Tagen unter Angabe der Rechnungsnummer.',
      56,
      end - 78,
      9,
    );
    text(page, 'Vielen Dank für deinen Auftrag.', 56, end - 100, 9);
  });
}
