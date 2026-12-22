---
title: Rechnungen schreiben als Kleinunternehmer
description: Rechnungen mit Live-PDF-Vorschau, Prüfung der Pflichtangaben und automatischem Hinweis nach § 19 UStG. Nach dem Festschreiben unveränderlich, mit lückenloser Nummer.
---

# Rechnungen

Eine Rechnung in BillJack entsteht als **Entwurf**, wird vor dem Festschreiben **geprüft** und ist danach **unveränderlich**. Dazwischen siehst du jederzeit, wie das fertige PDF aussieht.

<ScreenFrame name="invoice-editor" alt="Rechnungseditor mit Formular links und Live-PDF rechts" kind="editor" />

## Der Editor

- **Empfänger** aus deinen Kontakten wählen oder direkt neu anlegen. Die Anschrift wird in die Rechnung kopiert und ist dort änderbar.
- **Rechnungsdatum, Lieferdatum oder Leistungszeitraum**, Referenznummer und Zahlungsziel – als Datum und in Tagen, beide gekoppelt.
- **Betreff, Kopf- und Fußtext** mit Platzhaltern wie Rechnungsnummer, Zahlungsziel oder Leistungszeitraum; Textvorlagen zur Auswahl. Eine neue Rechnung an einen Kunden, der kein Unternehmen ist, bekommt im Fußtext einen eigenen Absatz mit dem neutralen Hinweis zum Verzugseintritt (30 Tage nach Fälligkeit und Zugang, § 286 Abs. 3 BGB), den du in den Textvorlagen ändern kannst; wechselst du zu einem Unternehmen, nimmt BillJack den unveränderten Absatz wieder heraus.
- **Positionen** aus deinem Produktkatalog oder als Freitext, mit Menge, Einheit, Preis und Rabatt in Prozent oder Euro; sortierbar, dazu ein Gesamtrabatt.
- **Live-PDF** neben dem Formular. Entwürfe werden automatisch gespeichert und haben noch keine Nummer.

Gerechnet wird in ganzen Cent: Jede Position wird kaufmännisch gerundet, die Summe ist die Summe der gerundeten Positionen. Es wird nie aus einer Gesamtsumme zurückgerechnet.

## Kleinunternehmerregelung eingebaut

Im Status Kleinunternehmer gibt es keine Umsatzsteuer – und BillJack sorgt dafür, dass auch keine auf dem Papier steht:

- Der **Hinweis auf die Steuerbefreiung** steht automatisch auf jeder Rechnung. Voreingestellt ist „Steuerfreie Leistung nach § 19 Abs. 1 UStG (Kleinunternehmerregelung).“ Du kannst ihn anpassen, aber nicht leeren.
- Steuersatz und Steuerbetrag sind technisch ausgeschlossen. Freitexte, die wie ein Steuerausweis aussehen – etwa „zzgl. 19 % MwSt.“ –, **blockieren das Festschreiben**. Ein solcher Ausweis würde sonst eine Steuerschuld auslösen. Erkannt werden auch Schreibweisen wie „Mehrwertsteuer (19 %)“, „MwSt-Satz 19 %“, „Umsatzsteuerbetrag“, „Umsatzsteuer in Höhe von 19 %“ oder „Die MwSt. ist im Preis enthalten“.
- Der **Leistungsort** wird aus dem Kontakt vorgeschlagen (Inland, Unternehmer im EU-Ausland, Drittland) und steuert passende Hinweise auf dem Dokument.
- Die Prüfung rechnet **vereinnahmt im laufenden Jahr + alle offenen Forderungen im Inland, gleich aus welchem Jahr + diese Rechnung** gegen die **Umsatzgrenze**. Hinweise gibt es ab 80 % und 95 %; würde die Rechnung die Grenze überschreiten, verlangt das Festschreiben eine ausdrückliche Bestätigung mit Erklärung. Im Gründungsjahr gilt die Grenze von 25.000 € – und nur im Kalenderjahr, in dem der Steuerstatus beginnt. Lag der Gesamtumsatz des Vorjahres über 25.000 €, obwohl der Steuerstatus noch Kleinunternehmer ist, verlangt das Festschreiben ebenfalls eine Bestätigung. Sind die vereinnahmten Beträge über der Grenze, steht ein dringender Eintrag in der Arbeitsliste. Den Steuerstatus ändert BillJack nie von selbst – das entscheidest du.

Mehr dazu im Ratgeber [Rechnung als Kleinunternehmer: Pflichtangaben](/ratgeber/kleinunternehmer-rechnung-pflichtangaben) und [Kleinunternehmergrenze](/ratgeber/kleinunternehmergrenze).

## Prüfen und festschreiben

Vor dem Festschreiben prüft BillJack die Pflichtangaben (liegt das Rechnungsdatum vor dem der zuletzt festgeschriebenen Rechnung, verlangt es dazu einen Grund): Firmenprofil mit Name, Anschrift und Steuernummer oder USt-IdNr., Name und Anschrift des Empfängers, Rechnungsdatum, Leistungsdatum oder -zeitraum, mindestens eine vollständige Position und den Hinweis zur Kleinunternehmerregelung.

Beim **Festschreiben** passiert alles oder nichts:

1. Die nächste Nummer aus dem Nummernkreis wird vergeben – lückenlos, auch wenn mehrere Personen gleichzeitig arbeiten.
2. Platzhalter werden aufgelöst, Absender und Empfänger als Momentaufnahme gespeichert.
3. Das PDF wird einmal erzeugt, gespeichert und mit einem SHA-256-Hash versiegelt.

Ab jetzt ist die Rechnung unveränderlich. Angezeigt, heruntergeladen und versendet wird immer **genau diese Datei**. Fehler behebst du mit [Storno oder Korrektur](/funktionen/storno-korrektur).

## Nach dem Festschreiben

- **Rechnungsliste** mit Status (Entwurf, Offen, Überfällig, Teilbezahlt, Bezahlt, Storniert), Fälligkeit, offenem Betrag und Summe aller offenen Rechnungen; Suche, Filter und CSV-Export.
- **Detailseite** mit PDF, Zahlungen, Versandhistorie und Zeitleiste.
- **Versand per E-Mail** aus deinem eigenen Postfach, siehe [E-Mail-Versand](/funktionen/e-mail-versand).
- **Zahlungen** werden aus dem Bank-Import zugeordnet; eine Barzahlung erfasst du als Bewegung der Barkasse und ordnest sie der Rechnung zu. Der Status ergibt sich daraus automatisch.
- **Duplizieren** – und für regelmäßige Leistungen eine [wiederkehrende Rechnung](/funktionen/wiederkehrende-rechnungen) anlegen.

## Nummernkreise und Briefpapier

Nummernkreise haben ein Format mit Variablen (`%NUMBER`, `%YYYY`, `%YY`, `%MM`, `%M`, `%DD`, `%D`) und eine Live-Vorschau. Die nächste Zahl kann nur erhöht werden – nie auf eine bereits vergebene; eine Nummer, die schon an einer übernommenen Rechnung hängt, wird übersprungen. Datumsvariablen (`%YYYY`, `%MM` …) stehen für das **Rechnungsdatum**: Eine am 30.12. datierte, am 02.01. festgeschriebene Rechnung trägt das alte Jahr. Im Briefpapier stellst du Logo, Akzentfarbe, Fußzeilen-Spalten und Falzmarken ein.

## Verwandte Seiten

- [Storno und Korrektur](/funktionen/storno-korrektur)
- [Angebote und Mahnwesen](/funktionen/angebote-mahnwesen)
- [E-Rechnung](/funktionen/e-rechnung)
- Ratgeber: [Rechnungskorrektur und Storno](/ratgeber/rechnungskorrektur-storno)
