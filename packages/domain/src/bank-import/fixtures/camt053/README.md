# Erfundene CAMT.053-Dateien

Alle Namen, IBANs, Referenzen und Beträge sind erfunden. Die IBANs haben eine gültige Prüfziffer,
ihre Bankleitzahl `99012345` gibt es nicht (Clearinggebiet 9 ist nicht vergeben). Die Struktur folgt
dem öffentlichen ISO-20022-Schema `camt.053.001.02`, `.04` und `.08`.

| Datei                    | Randfall                                                                               |
| ------------------------ | -------------------------------------------------------------------------------------- |
| `v02-basic.xml`          | Überweisung, Lastschrift, Kartenzahlung in USD, eine vorgemerkte Buchung, Salden       |
| `v04-reversal.xml`       | Lastschrift und ihre Rückgabe (`RvslInd`), Eintrag ohne Bankreferenz                   |
| `v08-batch.xml`          | Version .08 (`Sts/Cd`, `Pty`), Sammelbuchung mit zwei `TxDtls`, strukturierte Referenz |
| `v02-two-statements.xml` | zwei `Stmt` desselben Kontos (Februar und März)                                        |
| `two-accounts.xml`       | zwei `Stmt` verschiedener Konten                                                       |
| `usd-account.xml`        | Konto in USD                                                                           |
| `doctype.xml`            | DTD mit Entität                                                                        |
| `broken.xml`             | nicht wohlgeformt                                                                      |
| `unknown-version.xml`    | `camt.053.001.13`                                                                      |
