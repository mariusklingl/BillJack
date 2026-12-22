---
title: Storno und Rechnungskorrektur
description: Rechnung stornieren mit einem Klick oder teilweise korrigieren – mit eigenem Nummernkreis, Verweis auf die Ursprungsrechnung und automatischer Erstattung bei bereits bezahlten Rechnungen.
---

# Storno und Korrektur

Eine festgeschriebene Rechnung wird nie geändert. Stattdessen erzeugst du ein eigenes Dokument, das auf sie verweist – so bleibt alles nachvollziehbar.

<ScreenFrame name="credit-note" alt="Dialog zum Stornieren einer Rechnung mit Vorschau der Stornorechnung" kind="editor" />

## Storno mit einem Klick

Ein **Storno** erzeugt eine Stornorechnung über alle Positionen der Ursprungsrechnung mit umgekehrtem Vorzeichen. Die Ursprungsrechnung wechselt auf „Storniert“. Beide Dokumente zeigen die Verknüpfung, und eine stornierte Rechnung lässt sich nicht ein zweites Mal stornieren.

Musst du die Rechnung neu ausstellen, schreibst du danach eine neue – die alte Nummer bleibt vergeben und wird nie wiederverwendet.

### Alt-Rechnungen aus der Datenübernahme

Rechnungen, die du aus einer anderen Software übernommen hast, haben keine einzelnen Positionen. Ihr Storno besteht deshalb aus **einer Sammelposition** „Storno Rechnung RE-1001 vom 05.01.2027“ (Nummer und Datum der Ursprungsrechnung) über den Bruttobetrag. Empfänger ist der Kontakt zum Zeitpunkt des Stornos; hat er keine Anschrift, nennt BillJack das als fehlende Pflichtangabe, und das Storno bleibt blockiert, bis sie nachgetragen ist. Wurde die Rechnung ohne Kontakt übernommen, fragt der Storno-Dialog, an welchen Kontakt die Stornorechnung geht; die übernommene Rechnung selbst bleibt unverändert. Eine **Teilkorrektur** ist bei solchen Rechnungen nicht möglich – ohne Positionen gibt es nichts zu kürzen. Dann stornierst du und schreibst eine neue Rechnung.

## Teilkorrektur

Eine **Rechnungskorrektur** nimmt einzelne Positionen oder Beträge zurück, zum Beispiel bei Minderleistung, nachträglichem Rabatt oder Rückgabe. Der Grund ist wählbar, die Ursprungsrechnung ist Pflicht. Die Summe aller Korrekturen kann den Rechnungsbetrag nicht übersteigen.

## Was mit dem offenen Betrag passiert

- Zuerst sinkt der **offene Betrag** der Ursprungsrechnung.
- War sie bereits bezahlt, entsteht eine Überzahlung: An der Korrektur steht dann **„Erstattung fällig“**. Die Rücküberweisung ordnest du später der Korrektur zu.
- In der EÜR wirkt nur, was tatsächlich geflossen ist. Die Korrektur einer unbezahlten Rechnung ändert die EÜR nicht; eine Erstattung mindert die Einnahmen im Jahr der Auszahlung.

## Richtig benannt

Korrekturen haben einen **eigenen Nummernkreis** (zum Beispiel `RK-1001`), werden festgeschrieben und sind danach unveränderlich wie Rechnungen. Auf dem Dokument steht „Stornorechnung“ oder „Rechnungskorrektur“ – nie „Gutschrift“, denn dieser Begriff ist steuerlich für die Abrechnung durch den Leistungsempfänger reserviert. Jede Korrektur nennt Nummer und Datum der Ursprungsrechnung.

Versand und PDF funktionieren wie bei Rechnungen.

## Verwandte Seiten

- [Rechnungen](/funktionen/rechnungen)
- Ratgeber: [Rechnungskorrektur und Storno richtig machen](/ratgeber/rechnungskorrektur-storno)
