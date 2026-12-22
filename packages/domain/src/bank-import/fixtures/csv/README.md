# Erfundene Bank-CSV-Dateien (Profil `custom_csv`)

Alle Namen, IBANs, Verwendungszwecke und Beträge sind erfunden. Die Aufbauten folgen nur dem, was
deutsche Bank-Exporte allgemein ausmacht (Semikolon, Dezimalkomma, Windows-1252, Vorspann- und
Fußzeilen); keine Datei bildet den Export einer bestimmten Bank nach. Die IBANs haben eine gültige
Prüfziffer, ihre Bankleitzahl `99012345` gibt es nicht.

| Datei                  | Randfall                                                                                                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `semicolon-1252.csv`   | Windows-1252, Semikolon, Dezimalkomma mit Tausenderpunkt, Datum `DD.MM.YY`, vier Vorspann-Zeilen, eine Fußzeile mit anderer Spaltenzahl, Umlaute, `;` und `""` im Feld, zwei gleiche Zeilen |
| `comma-point.csv`      | UTF-8 ohne BOM, Komma, Dezimalpunkt mit Tausenderkomma, ISO-Datum, englische Spaltennamen, eine Nachkommastelle, `+`                                                                        |
| `debit-credit.csv`     | UTF-8 mit BOM, Soll/Haben in zwei Spalten, zwei Vorspann-Zeilen, Summenzeile mit gleicher Spaltenzahl, zwei Zweck-Spalten                                                                   |
| `indicator.csv`        | Tabulator, Datum `DD/MM/YYYY`, Betrag plus Kennzeichen `S`/`H`/`soll`                                                                                                                       |
| `broken-row.csv`       | eine Zeile mit unmöglichem Datum (31.02.)                                                                                                                                                   |
| `foreign-currency.csv` | Währungsspalte mit einer Zeile in USD                                                                                                                                                       |
