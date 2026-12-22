---
title: Kontoauszüge importieren und Zahlungen zuordnen
description: Kontoauszüge als CSV oder CAMT.053 importieren – mit Vorschau und ohne Duplikate – und Zahlungen in einem eigenen Arbeitsplatz Rechnungen und Belegen zuordnen. Mit Vorschlägen, Begründung und Regeln.
---

# Bank-Import und Zuordnung

Zuordnen ist die eigentliche Arbeit in der Buchhaltung: Welche Zahlung gehört zu welcher Rechnung, welcher Beleg zu welcher Abbuchung? BillJack macht daraus einen Arbeitsplatz, der in Sekunden statt Minuten denkt.

<ScreenFrame name="allocation" alt="Zuordnungs-Arbeitsplatz: offene Zahlungen links, Vorschläge mit Begründung rechts" kind="list" />

## Zahlungskonten

Du legst Konten an: **Bankkonto** (per CSV-Import), **Barkasse** und **„Privat bezahlt“** für Ausgaben, die du privat ausgelegt hast. Jedes Konto hat einen eigenen Reiter, dazu gibt es „Alle“.

Der **Kontostand** ergibt sich aus Anfangsbestand plus Bewegungen. Ein Feld „Saldo laut Bank“ zeigt eine Abweichung sofort als Warnung. Manuelle Bewegungen – Barkasse, Privatkonto, Korrektur – erfasst du direkt.

Für die **Barkasse** gelten zwei Sperren, weil ein Kassenbuch tagesgenau geführt werden muss:

- Der Bestand darf an **keinem Tag** unter 0 € fallen – auch nicht, wenn eine zurückdatierte Bewegung einen früheren Tag ins Minus drücken würde.
- Eine Bewegung, deren Datum **mehr als 10 Tage zurückliegt**, verlangt einen **Grund**. Er steht unveränderlich an der Bewegung.

## Import

1. Datei hochladen.
2. **Vorschau prüfen:** neue, bereits vorhandene und fehlerhafte Zeilen, Zeitraum, Summe.
3. Übernehmen. Erst jetzt wird geschrieben.

**Überlappende Exporte sind gefahrlos.** Jede Zeile bekommt einen Fingerabdruck; was schon da ist, wird nicht noch einmal angelegt. Passt bei einem festen CSV-Profil die Kopfzeile nicht zum Format, wird die ganze Datei abgelehnt – nichts wird halb übernommen. Importierte Zeilen sind unveränderlich, die Originaldatei bleibt gespeichert, und die Import-Historie zeigt Datei, Zeitpunkt und Anzahl.

::: info Unterstützte Formate
Jedes Bankkonto hat ein **Importformat**:

- **N26 · CSV** – ein fertiges Profil für das CSV-Exportformat von N26, einschließlich Fremdwährungsangaben.
- **CAMT.053 · XML** – der Kontoauszug im Standardformat der Banken (Versionen 02, 04 und 08), egal von welcher Bank.
- **CSV (eigene Zuordnung)** – für jede andere Bank: Du ordnest beim ersten Import die Spalten deiner Datei den Feldern zu (Kodierung, Trennzeichen, Datums- und Zahlenformat); BillJack merkt sich die Zuordnung für das Konto.

Ein direkter Bankabruf ist nicht eingebaut und bleibt <Badge type="info" text="geplant" />.
:::

## Der Zuordnungs-Arbeitsplatz

Offene Zahlungen links, Vorschläge und Suche rechts, **vollständig per Tastatur** bedienbar.

Jeder Vorschlag hat eine **Punktzahl und eine Begründung**, zum Beispiel „gleicher Betrag, RE-677 im Verwendungszweck“. Gewertet werden:

- die **Rechnungsnummer im Verwendungszweck** – tolerant gegenüber Schreibweisen wie „RE 677“, „RE -678“ oder „RE.681“,
- der **Betrag** im Vergleich zum offenen Betrag,
- **IBAN und Name** der Gegenpartei im Vergleich zum Kontakt,
- **Datum** und **Fremdwährungsbetrag**,
- die **Summe mehrerer offener Rechnungen** desselben Kontakts,
- deine eigenen **Regeln**.

Ab 80 Punkten gilt ein Vorschlag als „sicher“ und lässt sich mit anderen **gesammelt bestätigen**. Automatisch gebucht wird nur, was eine deiner Regeln ausdrücklich erlaubt.

## Was du zuordnen kannst

- **Eine Zahlung zu mehreren Dokumenten** und **mehrere Zahlungen zu einem Dokument**, mit änderbaren Teilbeträgen.
- **Differenz ausbuchen** bis zu einer Bagatellgrenze (Standard 1,00 €), mit Grund – etwa 39,90 € auf 39,99 €.
- **Skonto:** Zahlt der Kunde mit vereinbartem Abzug, schließt du den Rest der Rechnung als Skonto, mit Grund. Skonto gibt es nur zusammen mit einer Zahlung auf die Rechnung und höchstens bis 10 % des Rechnungsbetrags. Beides ändert die EÜR nicht – gezählt wird nur, was geflossen ist.
- **Direkt buchen ohne Beleg** für Fälle, die keinen brauchen: Privateinlage, Privatentnahme, Cashback, Umbuchung zwischen eigenen Konten.
- **Beleg in Fremdwährung als vollständig bezahlt** bestätigen: Der Euro-Betrag der Zahlung weicht oft vom geschätzten Betrag ab. Mit der Bestätigung wird der Betrag der Zahlung gebucht, und es bleibt kein Rest offen.
- **Erstattungen** mit dem ursprünglichen Beleg verknüpfen – eine Kartenerstattung mindert die Ausgabe.
- **Regeln** wie „Partner, IBAN oder Text enthält … → Kategorie, Kontakt oder privat“ – direkt aus einer Zuordnung heraus speichern. Eine Regel, die von selbst bucht, bucht eine Kategorie nur in deren Richtung – ein Geldeingang landet nie von selbst auf einer Ausgabekategorie. Das entscheidest du bei Hand-Buchungen selbst.
- **Eine Zeile ignorieren** – möglich nur ohne Zuordnung und nur mit **Grund**: Umbuchung zwischen eigenen Konten, von der Bank doppelt geliefert, privat oder sonstiges mit Text. Ein ignorierter Geldeingang zählt nicht zur EÜR; deshalb steht je offenem Steuerjahr ein Eintrag mit Anzahl und Summe in der Arbeitsliste, und die EÜR weist ihn als Warnung aus.

Eine Zuordnung lösen ist möglich, aber nichts verschwindet: BillJack schreibt eine Gegenbuchung, und das Protokoll zeigt beides. In einem abgeschlossenen Jahr sind keine Änderungen mehr möglich.

## Den Überblick behalten

Die Listen **„Zahlungen ohne Beleg“** und **„Belege ohne Zahlung“** zeigen, was noch fehlt. Zahlungen ohne Zuordnung stehen in der Arbeitsliste „Zu erledigen“ und werden ab dem elften Tag nach der Buchung als Warnung geführt – zeitnahes Erfassen ist eine Anforderung der GoBD.

Dazu kommt die **Abdeckung der Kontoauszüge**: Pro Konto zeigt BillJack, welche Zeiträume die Importe abdecken – bei CAMT.053 je Auszug in der Datei, sodass eine Lücke zwischen zwei Auszügen derselben Datei auffällt. Ein Import, bei dem Zeilen nicht lesbar waren und übersprungen wurden, gilt als **unvollständig**: Sein Zeitraum zählt nicht als lückenlos, und die Arbeitsliste nennt, wie viele Zeilen fehlen. Fehlt dazwischen ein Stück (Standard: mehr als 10 Tage) oder liegt der letzte Auszug länger zurück (Standard: 14 Tage), erscheint ein Hinweis in der Arbeitsliste – nie eine Sperre. Wer in einem Zeitraum wirklich keine Bewegungen hatte, bestätigt das mit Namen und Zeitpunkt im Protokoll.

## Verwandte Seiten

- [Belege](/funktionen/belege)
- [EÜR und Jahresabschluss](/funktionen/euer-jahresabschluss)
- [KI-Belegerkennung](/funktionen/ki-belegerkennung) – KI hilft bei schwierigen Fällen
