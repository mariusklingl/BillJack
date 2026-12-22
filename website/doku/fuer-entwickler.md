---
title: 'Für Entwickler: Architektur, Sicherheit, Fachregeln'
description: Die technische Dokumentation im Repository – Architektur, Sicherheitsregeln, Datenmodell, Fachregeln und Konventionen – und wann du welches Dokument brauchst.
---

# Für Entwickler: Architektur, Sicherheit, Fachregeln

Neben dieser Website liegt im Repository die technische Dokumentation in `docs/`. Sie ist **englisch** geschrieben und beschreibt, was gebaut ist; was nur geplant ist, steht als „planned“ darin. Hier die Übersicht, wann du welches Dokument brauchst.

## Die fünf Dokumente

- **[Architektur](__REPO_URL__/blob/main/docs/architecture.md)** – der Überblick in zwei Minuten: Monorepo, Module und ihre Grenzen, Kernel, Ablauf einer Anfrage, Jobs und Ereignisse, KI-Schicht, MCP-Server. Dort beginnst du.
- **[Sicherheit](__REPO_URL__/blob/main/docs/security.md)** – die Regeln, die jede Änderung einhalten muss: Anmeldung, Mandantentrennung, Geheimnisse, Uploads, Unveränderlichkeit, Lieferkette, KI. Am Ende stehen die **bekannten Einschränkungen**. Sicherheitslücken meldest du nicht öffentlich, sondern wie in [`SECURITY.md`](__REPO_URL__/blob/main/SECURITY.md) beschrieben.
- **[Datenmodell](__REPO_URL__/blob/main/docs/data-model.md)** – die Tabellen, ihre Beziehungen und was die Datenbank selbst absichert (Row-Level-Security, Trigger gegen nachträgliches Ändern).
- **[Fachregeln](__REPO_URL__/blob/main/docs/business-rules.md)** – alle Regeln mit ihrer ID (`R-…`) und dem Ort, an dem sie umgesetzt sind. Steuerliche Aussagen darin sind **keine Steuerberatung**.
- **[Funktionen](__REPO_URL__/blob/main/docs/features.md)** – die Funktionsliste mit den IDs (`INV-20`, `RCP-13` …), auf die Kommentare und Tests verweisen, und dem Stand jeder Funktion: gebaut, teilweise gebaut oder geplant.

Dazu kommen die [Konventionen](__REPO_URL__/blob/main/docs/conventions.md) für Code, Tests, Datenbank, Git und die UI-Bibliothek sowie [`CONTRIBUTING.md`](__REPO_URL__/blob/main/CONTRIBUTING.md) für den Ablauf eines Beitrags.

## Womit du anfängst

| Du willst …                                          | Lies …                                                                                    |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| verstehen, wie BillJack aufgebaut ist                | Architektur                                                                               |
| ein neues Fachmodul ergänzen                         | Architektur (Aufbau eines Moduls), Konventionen                                           |
| eine Tabelle oder Migration ändern                   | Datenmodell, Konventionen (Datenbank)                                                     |
| etwas ändern, das rechnet oder sperrt                | Fachregeln – die Regel-ID gehört in Kommentar und Test                                    |
| einen Endpunkt, Upload oder Login anfassen           | Sicherheit, vor allem die Checkliste für eine Änderung                                    |
| eine Schnittstelle für KI oder Automatisierung bauen | Architektur (KI-Schicht), [MCP verbinden](/doku/mcp-verbinden), [API-Einstieg](/doku/api) |

Den lokalen Start und die Regeln für Pull Requests findest du auf der Seite [Entwicklung](/doku/entwicklung).
