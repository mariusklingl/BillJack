---
title: E-Rechnung empfangen und ausstellen (XRechnung, ZUGFeRD)
description: BillJack liest eingehende E-Rechnungen (XRechnung, UBL, ZUGFeRD) beim Hochladen und aus dem Posteingang, bewahrt sie im Original auf und stellt auf Wunsch eigene Rechnungen als XRechnung aus.
---

# E-Rechnung

Seit 2025 müssen alle Unternehmen in Deutschland E-Rechnungen **empfangen** können – auch Kleinunternehmer. BillJack liest sie, statt sie nur abzulegen.

## Eingehende E-Rechnungen

- Eine E-Rechnung kommt als **XRechnung** (XML im Format CII oder UBL) oder als **ZUGFeRD-/Factur-X-PDF** herein, dessen eingebettetes XML BillJack herausliest – entweder über den [Posteingang](/funktionen/belege#posteingang) oder per **Hochladen** im Beleg-Editor. Eine hochgeladene XML-Datei, die keine lesbare E-Rechnung ist, wird abgelehnt. Ein PDF ohne eingebettetes XML und Fotos sind gewöhnliche Belege.
- BillJack liest die strukturierten Daten **deterministisch** aus und legt einen Beleg-Entwurf an: Lieferant, Belegnummer, Datum, Beträge, Positionen. Dafür braucht es keine KI, und eine KI liest eine E-Rechnung auch nicht nachträglich von selbst. Den Kontakt trägt BillJack nur ein, wenn genau ein Kontakt die IBAN der Rechnung hat; die IBAN selbst wird nie gespeichert. Nach dem Hochladen steht im Entwurf „Aus der E-Rechnung vorbelegt – bitte prüfen“.
- Die **Originaldatei** wird unverändert aufbewahrt und mit einem Hash gesichert. Maßgeblich ist der strukturierte Teil.
- XML wird sicher verarbeitet: Dokumenttyp- und Entitätsdeklarationen werden abgelehnt, nichts wird nachgeladen; Größe und Verschachtelung sind begrenzt.

## Eigene Rechnungen als XRechnung

Für Kleinunternehmer ist die E-Rechnung beim Ausstellen **freiwillig** – ein PDF per E-Mail bleibt zulässig. Wünscht ein Kunde eine E-Rechnung, erzeugst du sie aus der festgeschriebenen Rechnung als **XRechnung** (Version 3.0, Format CII) und lädst sie herunter; im Kleinunternehmer-Modus brauchst du dafür die Zustimmung deines Kunden, das PDF bleibt gültig. Vor dem Erzeugen prüft BillJack selbst, ob die Pflichtangaben vorhanden sind (unter anderem E-Mail und Telefon des Absenders, Ort und PLZ, E-Mail des Empfängers) und ob die Summen stimmen. Eine **amtliche Validierung** – etwa mit dem Prüfwerkzeug der KoSIT – findet nicht statt; die Oberfläche sagt das auch.

<Badge type="info" text="geplant" /> Ausgehende Rechnungen als ZUGFeRD-PDF.

## Verwandte Seiten

- [Belege](/funktionen/belege)
- [KI-Belegerkennung](/funktionen/ki-belegerkennung)
- Ratgeber: [E-Rechnung: was Kleinunternehmer wissen müssen](/ratgeber/e-rechnung-kleinunternehmer)
