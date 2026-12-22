---
title: Rechnungen per E-Mail versenden
description: Rechnungen aus deinem eigenen Postfach versenden – mit Vorschau, Vorlagen und Platzhaltern, Ablage im Ordner „Gesendet“ und Versandprotokoll am Dokument.
---

# E-Mail-Versand

BillJack verschickt deine Rechnungen aus **deinem eigenen Postfach** – deine Kunden sehen deine Adresse, nicht die eines Dienstleisters.

<ScreenFrame name="send-dialog" alt="Versand-Dialog mit Empfänger, Betreff, Mailtext und PDF-Anhang" kind="editor" />

## Postfach verbinden

- **SMTP** für den Versand, **IMAP** zum Ablegen der Mail im Ordner „Gesendet“ – mit Verbindungstest.
- Verbindungen nur verschlüsselt, das Zertifikat wird geprüft.
- Die Zugangsdaten werden **verschlüsselt** gespeichert und nie wieder angezeigt. Wer sie ändern will, muss sich erneut bestätigen.

## Der Versand-Dialog

- Empfänger aus dem Kontakt, dazu CC und BCC.
- Betreff und Text aus einer **Vorlage** mit Platzhaltern; Vorlagen je Dokumenttyp – Rechnung, Korrektur, Erinnerung.
- Das festgeschriebene **PDF als Anhang** und eine **Vorschau** der Mail vor dem Senden.
- Auf Wunsch eine **Kopie an dich** (BCC) als feste Einstellung.

Festschreiben sendet nie von selbst: Nach dem Festschreiben öffnet sich der Dialog, und du entscheidest. Nur bei [wiederkehrenden Rechnungen](/funktionen/wiederkehrende-rechnungen) mit der Stufe „festschreiben und senden“ geht eine Mail automatisch hinaus – und dann nur an die Adresse, die am Kontakt als Rechnungsempfänger hinterlegt ist.

## Versandprotokoll

Am Dokument siehst du, **wann, an wen und mit welchem Ergebnis** versendet wurde. Fehlgeschlagene Mails erscheinen in der Arbeitsliste und lassen sich erneut senden.

<Badge type="info" text="geplant" /> Anmeldung am Postfach per OAuth (zum Beispiel bei Microsoft 365 oder Google).

## Verwandte Seiten

- [Rechnungen](/funktionen/rechnungen)
- [Belege – Posteingang](/funktionen/belege#posteingang)
