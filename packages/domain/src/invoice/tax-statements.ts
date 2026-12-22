// R-KU-08: a small business must not state VAT. A free text that reads like a tax statement
// ("zzgl. 19 % MwSt.", "inkl. USt") would make the tax owed (§ 14c UStG), so finalizing is
// blocked. The notice of § 19 itself ("… wird keine Umsatzsteuer berechnet") and the words for
// tax numbers ("USt-IdNr.", "Steuernummer") are not statements.

export interface TaxStatementMatch {
  /** Position of the first character in the text. */
  readonly index: number;
  /** The words that look like a tax statement, as written. */
  readonly excerpt: string;
}

// A tax word on its own: not part of a longer word ("UStG", "umsatzsteuerfrei") and not the start
// of a VAT ID ("USt-IdNr.", "Umsatzsteuer-Identifikationsnummer"). A rate or amount may follow as
// part of the word: "MwSt-Satz", "USt.-Betrag", "Umsatzsteuerbetrag".
// Abbreviations keep their dot ("MwSt."); a full word never takes the full stop of a sentence.
const DASH = String.raw`[-\u2010\u2011]`;
const PART = String.raw`(?:satz|sätze|betrag|beträge|anteil)`;
const TAX = String.raw`(?<!\p{L})(?:(?:mwst|ust)(?!\p{L})(?!\.?\s*${DASH}\s*id)\.?(?:\s*${DASH}\s*${PART}(?!\p{L}))?|(?:mehrwertsteuer|umsatzsteuer)(?:${PART}|\s*${DASH}\s*${PART})?(?!\p{L})(?!\s*${DASH}\s*id))`;
const RATE = String.raw`(?<![\d.,])\d{1,2}(?:[.,]\d{1,2})?\s?(?:%|prozent(?!\p{L}))`;
const AMOUNT = String.raw`-?\d{1,3}(?:\.?\d{3})*,\d{2}`;
const MONEY = String.raw`${AMOUNT}\s?(?:€|eur(?:o)?(?!\p{L}))?`;
// A rate or an amount, perhaps in brackets: "(19 %)", "19,00 €".
const FIGURE = String.raw`\(?\s*(?:${RATE}|${MONEY})(?:\s*\))?`;
// Short words between a tax word and its figure: "Umsatzsteuer in Höhe von 19 %", "MwSt von 19 %".
const LINK = String.raw`(?:in\s+höhe\s+von|i\.\s?h\.\s?v\.|von|beträgt|betragen|zu|mit|je|à)`;
// "zzgl.", "inkl.", "enthält" … – words that put a tax on top of or into an amount.
const ADDING = String.raw`(?<!\p{L})(?:zzgl|zuzgl|zuzüglich|inkl|incl|inklusive|einschl|einschließlich|enthält|enthalten|enthaltene[rn]?|plus|ausgewiesene[rn]?)(?!\p{L})\.?`;
// Words allowed between such a word and the tax word: "zzgl. der gesetzlichen 19 % MwSt.".
const FILLER = String.raw`(?:\(?${RATE}\)?|${MONEY}|der|die|den|ges\.|gesetzl\.|gesetzliche[rn]?|geltende[rn]?|jeweils|aktuelle[rn]?|derzeit|anfallende[rn]?|deutsche[rn]?|von|in\s+höhe\s+von)`;

const STATEMENT = new RegExp(
  [
    // zzgl. 19 % MwSt. · inkl. USt · netto zzgl. gesetzlicher Umsatzsteuer · enthält 3,80 € USt
    String.raw`${ADDING}(?:\s+${FILLER}){0,3}\s+${TAX}`,
    // 19 % USt: 47,50 € · 7 % Umsatzsteuer · 3,80 € MwSt. · 19 % (MwSt.)
    String.raw`(?:${RATE}|${MONEY})\s*\(?\s*(?:der\s+)?${TAX}(?:\s*\))?(?:\s*:?\s*${MONEY})?`,
    // MwSt. 19 % · USt: 47,50 € · Mehrwertsteuer (19 %): 19,00 € · USt.-Betrag: 3,80 € ·
    // Umsatzsteuer in Höhe von 19 %
    String.raw`${TAX}\s*(?::\s*)?(?:${LINK}\s+)?${FIGURE}(?:\s*:?\s*${MONEY})?`,
    // MwSt. enthalten · Umsatzsteuer ist im Preis inbegriffen – not "keine MwSt. enthalten"
    String.raw`(?<!kein(?:e|er|en)?\s+)${TAX}\s+(?:(?:ist|sind|wird|werden)\s+)?(?:(?:im|in\s+dem)\s+(?:preis|betrag)\s+)?(?:enthalten|inbegriffen|inklusive|ausgewiesen)(?!\p{L})`,
  ].join('|'),
  'giu',
);

/** Every place in `text` that reads like a VAT statement, in order of appearance. */
export function findTaxStatements(text: string): TaxStatementMatch[] {
  const matches: TaxStatementMatch[] = [];
  for (const match of text.matchAll(STATEMENT)) {
    matches.push({ index: match.index, excerpt: match[0].trim() });
  }
  return matches;
}
