---
title: Selbst gehostete Alternative zu Cloud-Buchhaltung
description: Buchhaltung selbst hosten oder im Cloud-Abo nutzen? Ein sachlicher Vergleich nach Kriterien – Datenhoheit, Kosten, Betrieb, Export, KI, Schnittstellen und steuerlicher Umfang.
---

# Selbst gehostet oder Cloud-Abo?

Viele Selbständige erledigen ihre Buchhaltung in einer Cloud-Software im Abo. Das ist bequem: Der Anbieter betreibt alles, du meldest dich an. BillJack geht den anderen Weg – die Software läuft **auf deinem eigenen Server**. Welcher Weg besser passt, hängt von deinen Prioritäten ab. Diese Seite hilft beim Abwägen, ohne Seitenhiebe.

<CompareTable />

## Wann selbst hosten sinnvoll ist

- **Du willst wissen, wo deine Daten liegen.** Rechnungen, Kundendaten und Bankbewegungen bleiben auf einem Server, den du auswählst – zu Hause, bei einem Hoster deiner Wahl oder im Firmennetz.
- **Du willst nicht von einem Anbieter abhängen.** Preise, Funktionsumfang und Geschäftsbedingungen eines Abos können sich ändern. Mit offener Software und vollständigem Export in offenen Formaten bleibst du handlungsfähig.
- **Du willst nachvollziehen, was die Software tut.** Der Quelltext ist offen, die Fachregeln haben IDs und Tests.
- **Du willst KI kontrolliert einsetzen.** Mit eigenem Schlüssel, standardmäßig aus, mit Protokoll – oder gar nicht.
- **Du willst automatisieren.** API, MCP-Server und Webhooks stehen allen offen, ohne Tarifstufe.

## Wann ein Cloud-Abo besser passt

- **Du willst dich um keinen Server kümmern.** Selbst hosten heißt: Updates einspielen, Backups prüfen, den Server sicher halten. BillJack macht das so einfach wie möglich – erledigen musst du es trotzdem selbst oder jemand, dem du vertraust.
- **Du brauchst mehr steuerlichen Umfang.** BillJack konzentriert sich auf die Einnahmenüberschussrechnung und die Kleinunternehmerregelung. Umsatzsteuer-Voranmeldungen, Bilanz oder Lohn deckt es nicht ab.
- **Du willst eine direkte Bankanbindung.** BillJack importiert heute CSV- und CAMT.053-Dateien; ein direkter Abruf ist geplant.
- **Du willst Support mit Ansprechpartner.** Bei BillJack helfen Dokumentation und Community.

## Was „selbst hosten“ konkret bedeutet

1. Einen Server mit Docker bereitstellen und eine Domain darauf zeigen lassen.
2. BillJack mit Docker Compose bauen und starten – TLS-Zertifikate kommen automatisch.
3. Ein Backup-Ziel eintragen und den Wiederherstellungstest im Blick behalten.
4. Gelegentlich ein Update einspielen.

Die Schritte im Detail: [Installation](/doku/installation) · [Backup](/doku/backup) · [Update](/doku/update).

## Umzug aus einer Cloud-Buchhaltung

- **Vorher exportieren:** Rechnungen, Belege und Auswertungen musst du weiter aufbewahren – auch nach einer Kündigung. Sichere sie vollständig, bevor der Zugang endet.
- **Nummernkreise fortsetzen:** In BillJack setzt du die nächste Rechnungsnummer auf den aktuellen Stand, damit die Nummerierung nahtlos weiterläuft.
- **Zum Jahreswechsel umsteigen** ist am einfachsten, weil dann eine EÜR vollständig in einem System entsteht.

Mehr zur Aufbewahrung im Ratgeber [Belege richtig aufbewahren](/ratgeber/belege-aufbewahren).
