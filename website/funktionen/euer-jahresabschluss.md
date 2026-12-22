---
title: EÜR erstellen und Jahresabschluss
description: Die Einnahmenüberschussrechnung nach amtlichen Zeilen, mit Drilldown bis zum Beleg, ELSTER-Übertragungshilfe, Jahresabschluss-Check und Kleinunternehmer-Wächter.
---

# EÜR und Jahresabschluss

Die Einnahmenüberschussrechnung entsteht in BillJack nicht am Jahresende, sondern laufend – aus deinen Zuordnungen. Am Ende prüfst du, schließt ab und überträgst die Werte.

<ScreenFrame name="euer" alt="EÜR mit Zeilen und Kennzahlen, eine Zeile aufgeklappt bis zu den Buchungen" kind="report" />

## EÜR nach amtlichen Zeilen

- Darstellung nach den **Zeilen und Kennzahlen der Anlage EÜR**, Gruppen aufklappbar; Zeitraum Jahr, Quartal oder Monat.
- **Drilldown:** Zeile → Kategorien → einzelne Buchungen → Beleg.
- **Entnahmen und Einlagen** werden immer ausgewiesen.
- Gezählt wird nach dem **Zufluss-/Abflussprinzip**: was im Zeitraum tatsächlich geflossen ist.
- **EÜR als PDF.**
- **Vom Geldfluss zum Gewinn:** Eine Überleitung zeigt alle zugeordneten Zahlungen des Zeitraums und was davon nicht in den Gewinn eingeht (Umbuchungen, Entnahmen, Einlagen, privat bezahlte Anteile, Abschreibungen). So lässt sich der Gewinn bis zu den Bankbewegungen zurückverfolgen.
- **Ignorierte Geldeingänge** zählen nicht zur EÜR. Die EÜR zeigt sie mit Anzahl und Summe als Warnung, damit keine Einnahme unbemerkt verschwindet.

Kategorien zeigen auf eine stabile interne Position; ein Schema je Steuerjahr übersetzt sie in Zeile und Kennzahl. So wandern die Zuordnungen mit, wenn sich die Zeilennummern des Formulars ändern. Ist das Formular eines neuen Jahres noch nicht hinterlegt und geprüft, zeigt BillJack die Werte nach dem Vorjahresformular mit Hinweis – und „Jahr abschließen“ bleibt gesperrt.

## ELSTER-Übertragungshilfe

Die Werte stehen in der **Reihenfolge des Formulars** mit Kopier-Knöpfen und Kontrollsummen bereit. Die Übermittlung an das Finanzamt machst du selbst in ELSTER; eine direkte Übermittlung aus BillJack ist nicht vorgesehen.

## Jahresabschluss-Check

Bevor du ein Jahr abschließt, zeigt BillJack, was noch offen ist. Manches verhindert das Abschließen, anderes ist nur ein Hinweis.

- **Hindernisse:** Das Jahr ist noch nicht zu Ende, oder es ist der 10.01. des Folgejahres noch nicht vorbei, Zeilen des Vordrucks sind nicht abgeglichen, Bankbewegungen sind nicht zugeordnet, Entwürfe sind auf das Jahr datiert, Kategorien haben keine Zeile, die offenen Beträge stimmen nicht zu den Zuordnungen, oder Abschreibungen sind noch nicht gebucht.
- **Hinweise:** noch unbezahlte Belege des Jahres (sie zählen erst im Jahr der Zahlung), Zahlungen rund um den Jahreswechsel, Geschenke ohne Empfänger, Lücken bei den Kontoauszügen und Erstattungen auf Anlagegüter.

Abschließen lässt sich ein Jahr **frühestens am 11.01. des Folgejahres**: Bis zum 10.01. können regelmäßig wiederkehrende Zahlungen noch zum alten Jahr gehören.

Die **10-Tage-Regel** für regelmäßig wiederkehrende Zahlungen wendet BillJack automatisch an, wenn Wiederkehr, Fälligkeit und Leistungszeitraum bekannt sind. Fehlt eine Angabe, erscheint die Zahlung als Kandidat mit Rückfrage. Mehr dazu im Ratgeber [10-Tage-Regel](/ratgeber/zehn-tage-regel).

**Jahr abschließen** speichert eine Momentaufnahme mit Werten und PDF und sperrt das Jahr gegen spätere Änderungen. Abschließen in BillJack ist nicht Abgeben: Nach dem Abschluss bleibt „Anlage EÜR abgeben“ bis zur Frist in der Arbeitsliste. BillJack weiß nicht, ob du in ELSTER abgegeben hast; der Eintrag endet mit der Frist.

## Kleinunternehmer-Wächter und Fristen

- Die Übersicht zeigt deinen **Gesamtumsatz** im Verhältnis zur Vorjahresgrenze von 25.000 € und zur Grenze von 100.000 € im laufenden Jahr – mit linearer Hochrechnung aus dem bisherigen Umsatz des Jahres und Warnstufen bei 80 % und 95 %. Der Gesamtumsatz wird getrennt von den EÜR-Einnahmen berechnet, denn beides ist nicht dasselbe.
- **Fristen** stehen in der Arbeitsliste: die Abgabe der EÜR (mit Verschiebung auf den nächsten Werktag, wenn das Fristende auf ein Wochenende oder einen Feiertag fällt) und – wenn du Vorauszahlungen erfasst hast – die Termine der Einkommensteuer-Vorauszahlung.

## Steuer-Rücklage und Vorauszahlungen

BillJack berechnet nicht deine Steuer. Wenn du es unter **Einstellungen › Steuer** einschaltest, zeigt die Übersicht eine Karte „Rücklage“: wie viel nach **deinem eigenen Satz** vom Gewinn laut EÜR zurückgelegt sein sollte, wie viel du bereits ans Finanzamt gezahlt hast (Kategorie „Einkommensteuer / Vorauszahlung (privat)“) und was noch offen ist. Die Rücklage ist keine Buchung und ändert die EÜR nicht. Trägst du die vier Beträge aus deinem Vorauszahlungsbescheid ein, erinnert die Arbeitsliste an die Termine (10.03., 10.06., 10.09., 10.12.; fällt ein Tag auf ein Wochenende oder einen Feiertag, gilt der nächste Werktag).

## Für die Steuerberatung

Gib deiner Steuerberatung einen Zugang mit der Rolle **Lesen** oder exportiere unter **Einstellungen › Export** ein Jahr als ZIP: EÜR als PDF, Journal der Zuordnungen, Rechnungen und Belege samt Dateien und das Anlagenverzeichnis. Der Jahresexport enthält auch alles, worauf die Zeilen des Jahres verweisen: die im Folgejahr bezahlte Rechnung des Jahres, die Bankzeile vom Januar, die die 10-Tage-Regel ins Vorjahr gelegt hat, dazu die Kategorien, Kontakte und Zahlungskonten und alle Dateien, die diese Zeilen nennen. Keine Zeile im Archiv verweist auf etwas, das darin fehlt. Siehe [Sicherheit und GoBD](/funktionen/sicherheit-gobd).

## Verwandte Seiten

- [Anlagen](/funktionen/anlagen)
- [Bank-Import und Zuordnung](/funktionen/bank-import-zuordnung)
- Ratgeber: [EÜR selbst erstellen](/ratgeber/euer-selbst-erstellen) · [Kleinunternehmergrenze](/ratgeber/kleinunternehmergrenze)
