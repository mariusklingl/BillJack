---
title: Belege erfassen und digital ablegen
description: Belege per Upload, Handyfoto oder Posteingang erfassen, auf Kategorien aufteilen, Eigenbelege erzeugen und § 13b-Fälle erkennen. Nach dem Fertigstellen unveränderlich.
---

# Belege

Ausgaben und sonstige Einnahmen landen als Beleg in BillJack: Datei rein, Formular ausfüllen – oder ausfüllen lassen –, fertigstellen.

<ScreenFrame name="receipt-editor" alt="Beleg-Editor mit Belegvorschau links und Formular rechts" kind="split" />

## Erfassen

- **Hochladen** mehrerer Dateien auf einmal: PDF, PNG und JPG (auch Handyfotos). Der Dateityp wird am Inhalt erkannt, nicht an der Endung. Auch eine **E-Rechnung** lässt sich hochladen: als XML-Datei (CII oder UBL) oder als ZUGFeRD-/Factur-X-PDF mit eingebettetem XML – siehe [Automatisch ausgelesen](#automatisch-ausgelesen).
- **Editor zweigeteilt:** Belegvorschau links, Formular rechts.
- **Felder:** Ausgabe oder Einnahme, Belegnummer, Belegdatum, Lieferant oder Kunde (aus den Kontakten oder als freier Name), Lieferdatum oder Leistungszeitraum, Fälligkeit, Notiz.
- **Positionen:** Ein Beleg kann auf mehrere Kategorien aufgeteilt werden. Die Summe der Positionen ist der Belegbetrag.
- **Kategorie-Auswahl** mit Favoriten, zuletzt verwendeten und Suche nach Stichwort – jede Kategorie mit Erklärtext und der EÜR-Zeile, in der sie landet.
- **„Wie bezahlt?“** direkt beim Erfassen: über das Bankkonto (später zuordnen), bar oder privat ausgelegt. Bei bar und privat legt BillJack die passende Bewegung selbst an und ordnet sie zu.
- **Aus einer Banktransaktion** einen Beleg anlegen – vorbefüllt und sofort zugeordnet.

## Automatisch ausgelesen

Eine E-Rechnung füllt den Beleg-Entwurf deterministisch aus ihren strukturierten Daten – egal, ob du sie hochlädst (XML-Datei oder ZUGFeRD-PDF) oder sie über den Posteingang kommt. Nach dem Hochladen steht im Entwurf der Hinweis „Aus der E-Rechnung vorbelegt – bitte prüfen“, mit den Auffälligkeiten beim Auslesen. Eine XML-Datei, die keine lesbare E-Rechnung ist, lehnt BillJack ab. Eine KI liest E-Rechnungen nicht automatisch. Für hochgeladene PDFs und Fotos kann die [KI-Belegerkennung](/funktionen/ki-belegerkennung) Vorschläge machen – wenn du sie einschaltest.

## Posteingang

Verbinde ein Postfach per IMAP – **nur lesend** und nur die Ordner, die du auswählst. Rechnungen im Anhang landen als Beleg-Entwurf im **Eingang** und werden ausgelesen; nach dem Fertigstellen ordnest du sie wie jeden Beleg einer Zahlung zu. BillJack löscht und verschiebt nichts in deinem Postfach.

Mails und Anhänge sind fremder Inhalt und werden entsprechend behandelt: Typ-Erkennung am Inhalt, Größen- und Mengengrenzen, keine Ausführung, Archive werden nicht entpackt, Links nie abgerufen. Weil jeder dir eine Mail schicken kann, gilt:

- **Absenderfilter je Postfach:** „alle“ (Standard, damit die Rechnung eines neuen Lieferanten nicht verloren geht) oder „nur bekannte Kontakte“. Bekannt heißt: Die ganze Absenderadresse steht bei einem Kontakt. Der Filter ist **kein Herkunftsbeweis** – eine Adresse lässt sich fälschen. Zurückgehaltene Mails werden gezählt und mit Domain und Betreff aufgelistet, Anhänge werden nicht übernommen; im Postfach ändert sich nichts.
- **KI liest nur Post bekannter Absender von selbst**, und nur innerhalb des Anteils am Monatslimit, der für den Posteingang vorgesehen ist (50 %). Alles andere wird ohne KI als Entwurf angelegt; im Entwurf bleibt „Mit KI lesen“.
- **Deckel je Absender:** höchstens 10 Anhänge je Absenderadresse und Abruf; weitere Mails derselben Adresse bleiben im Postfach und werden beim nächsten Abruf gelesen.
- **Andere Bankverbindung als bisher:** Nennt eine E-Rechnung eine IBAN, die vom Kontakt abweicht, steht am Eingang eine Warnung und in „Zu erledigen“ ein Eintrag – bis du die Bankverbindung über einen zweiten Weg geprüft und bestätigt hast. Die IBAN wird dabei nicht in den Kontakt übernommen.

## Fachlich sauber

- **Fertigstellen** macht den Beleg unveränderlich. Fehler behebst du durch Stornieren und Neuerfassen – die Datei bleibt verknüpft. Hatte BillJack die Zahlung eines bar oder privat bezahlten Belegs selbst gebucht, nimmt es sie beim Stornieren mit einer **Gegenbewegung** zurück: auf demselben Konto, am Tag des Stornos, beide Zeilen auf „Umbuchung zwischen eigenen Konten“. Nichts wird gelöscht; der neu erfasste Beleg bucht seine Zahlung einmal selbst. Geht das nicht (etwa im abgeschlossenen Jahr oder wegen der Kassenregel), bleibt die Zeile offen und in der Arbeitsliste.
- **Dublettenwarnung** bei gleicher Datei oder gleicher Belegnummer beim selben Lieferanten.
- **Fremdwährung:** Originalbetrag und Währung stehen am Beleg; gebucht wird der Euro-Betrag der Zahlung. Beim Zuordnen bestätigst du, dass der Beleg damit vollständig bezahlt ist.
- **Eigenbeleg**, wenn kein Fremdbeleg existiert – mit Pflichtangaben zu Datum, Betrag, Empfänger, Anlass und dem Grund für das Fehlen. Auch für Tagespauschale, Fahrten und Verpflegung.
- **Pflichtfelder je Kategorie:** Bewirtung verlangt Anlass, Teilnehmer und Ort; Geschenke den Empfänger.
- **Privater Anteil** je Position, etwa beim Mobilfunkvertrag. Der private Teil zählt nicht als Betriebsausgabe.
- **Ausländische Anbieter ohne Umsatzsteuer (§ 13b UStG):** Auch Kleinunternehmer schulden dafür deutsche Umsatzsteuer. BillJack kennzeichnet solche Belege, berechnet Bemessungsgrundlage und Steuer (19 %) und ordnet das Quartal der Voranmeldung zu – **je Fall**: Sitzt der Anbieter in der EU, zählt der Leistungstag (bei einem Zeitraum sein letzter Tag); sitzt er in einem Drittland, der Tag der Rechnung, spätestens das Ende des Monats nach der Leistung. Fehlt eine Angabe, rechnet BillJack nicht still weiter, sondern nennt die Annahme, die es getroffen hat. Bei einem Beleg in Fremdwährung ist die Grundlage der Euro-Betrag zum Monatsdurchschnittskurs des Bundesfinanzministeriums, den du einträgst; ohne ihn rechnet BillJack mit deinem Euro-Betrag und kennzeichnet den Beleg als „vorläufig“. Die Summen je Quartal samt Frist stehen in der Auswertung `GET /api/v1/reports/reverse-charge`; stornierte Belege sind darin nicht mitgerechnet, werden je Quartal aber mit Anzahl und Steuer genannt, weil eine schon abgegebene Voranmeldung dann zu berichtigen sein kann; die Steuer des laufenden Quartals zeigt die Übersicht als Hinweis neben der [Steuer-Rücklage](/funktionen/euer-jahresabschluss#steuer-rucklage-und-vorauszahlungen), wenn du sie einschaltest. Die Übermittlung an ELSTER machst du selbst.
- **Anschaffungen** über den Grenzen für geringwertige Wirtschaftsgüter führen direkt in die [Anlagen](/funktionen/anlagen).

## Verwandte Seiten

- [KI-Belegerkennung](/funktionen/ki-belegerkennung)
- [Bank-Import und Zuordnung](/funktionen/bank-import-zuordnung)
- Ratgeber: [Belege richtig aufbewahren](/ratgeber/belege-aufbewahren)
