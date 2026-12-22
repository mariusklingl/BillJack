# Profiles for taking over data from another program

A **profile** is only a **mapping table**: it says which column of the other program's CSV export
belongs to which BillJack field. It contains no code and no data. BillJack reads every file the
same way – with the column mapping you confirm on screen – and a profile just pre-fills that
mapping so that you only check it.

This folder holds the instructions; the proposal itself comes from the header words of the file
(`csv-table.ts`, `HEADER_HINTS`). Nothing is applied without you confirming it.

## Taking over from sevdesk

1. In sevdesk, export the lists you want to take over as CSV (contacts, products, invoices) –
   the export function of the respective list. Keep the files outside the repository: they hold
   real business data and never belong into code, tests or commits.
2. In BillJack open **Einstellungen → Datenübernahme**. Set the **start values of the number
   ranges first** (only possible while no number has been handed out), then take over contacts,
   products and invoices.
3. Choose the file. BillJack proposes encoding, delimiter, header line and a mapping. Check each
   field against the example values shown next to the column.

### Mapping tables (check against your export)

Column names differ between versions and settings; match by meaning, not by spelling.

| BillJack field (contacts)  | Usually the column called |
| -------------------------- | ------------------------- |
| Kundennummer (`number`)    | Kundennummer              |
| Firma (`organizationName`) | Organisation / Firma      |
| Vorname / Nachname         | Vorname / Nachname        |
| Straße, PLZ, Ort, Land     | Straße, PLZ, Ort, Land    |
| E-Mail, Telefon            | E-Mail, Telefon           |
| USt-IdNr.                  | USt-IdNr.                 |
| Notiz                      | Beschreibung / Notiz      |

| BillJack field (products) | Usually the column called                                 |
| ------------------------- | --------------------------------------------------------- |
| Artikelnummer             | Artikelnummer                                             |
| Name                      | Titel / Bezeichnung                                       |
| Beschreibung              | Beschreibung                                              |
| Einheit                   | Einheit                                                   |
| Preis                     | Verkaufspreis (netto – a small business has no tax split) |

| BillJack field (old invoices) | Usually the column called                                |
| ----------------------------- | -------------------------------------------------------- |
| Rechnungsnummer               | Rechnungsnummer                                          |
| Rechnungsdatum                | Datum                                                    |
| Brutto                        | Gesamt (brutto)                                          |
| Offen                         | Offener Betrag                                           |
| Empfänger                     | Kunde                                                    |
| Kundennummer                  | Kundennummer                                             |
| PDF                           | the file name of the original PDF, when the list has one |

### Rules worth knowing

- **Dry run first.** The preview reads every line and writes nothing; it tells you which lines
  would be created, which are duplicates and which cannot be read (line number and reason – never
  the content).
- **A second run creates nothing.** A contact is a duplicate by its customer number, or – without
  a number – by name and zip; a product by its number or name; an invoice by its number.
- **Old invoices are unchangeable.** They come with their original PDF, one by one, are marked as
  taken over and can only be corrected by a cancellation, like every invoice. Only the gross amount
  and the open amount are taken over; the tax split stays with the PDF.
- **An invoice needs a tax status of its date.** If the date lies before the first tax status you
  entered under _Unternehmen_, add that period first.
- **Reconciliation.** After the takeover, compare count, gross sum and open sum with the old
  program (`GET /migration/summary`, shown in the last step).

## Other programs

Same procedure: export as CSV, choose the file, map the columns, dry run, import. A new profile is
a new table like the ones above in this file – no code change.
