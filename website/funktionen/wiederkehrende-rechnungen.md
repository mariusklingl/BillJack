---
title: Wiederkehrende Rechnungen und Abos
description: Wiederkehrende Rechnungen mit Leistungszeitraum, Terminvorschau und vier Automatik-Stufen – vom Erinnern bis zum automatischen Versand. Kein Zeitraum wird doppelt abgerechnet.
---

# Wiederkehrende Rechnungen

Wartungsverträge, Hosting, monatliche Pauschalen: Eine Abo-Vorlage erzeugt die Rechnungen für dich – genau so automatisch, wie du es willst.

<ScreenFrame name="recurring" alt="Detailseite einer wiederkehrenden Rechnung mit Terminvorschau und Lauf-Historie" kind="list" />

## Vorlage und Intervall

- Die Vorlage bearbeitest du im gewohnten **Rechnungseditor** – mit Platzhaltern statt Nummer.
- **Intervall:** alle N Tage, Wochen, Monate oder Jahre; Startdatum und optionales Enddatum.
- Monatsintervalle behalten den Tag des Startdatums. Gibt es ihn im Zielmonat nicht (etwa den 31.), gilt der Monatsletzte.
- **Vorschau der nächsten Termine** mit Datum und Leistungszeitraum.

## Leistungszeitraum

Jede erzeugte Rechnung trägt einen Leistungszeitraum nach der Regel der Vorlage:

| Regel                    | Beispiel: Lauf am 07.07.                 |
| ------------------------ | ---------------------------------------- |
| Kalendermonat (Standard) | 01.07.–31.07.                            |
| Termin zu Termin         | 07.07. bis zum Tag vor dem nächsten Lauf |
| Vormonat                 | 01.06.–30.06.                            |
| ohne                     | kein Zeitraum                            |

## Vier Automatik-Stufen

| Stufe                        | Was passiert                                                          |
| ---------------------------- | --------------------------------------------------------------------- |
| **Erinnern**                 | Die Rechnung erscheint unter „Erstellbereit“ und in der Arbeitsliste. |
| **Entwurf** (Standard)       | BillJack legt einen Entwurf an, du prüfst und schreibst fest.         |
| **Festschreiben**            | Die Rechnung wird geprüft und festgeschrieben.                        |
| **Festschreiben und senden** | … und per E-Mail an den hinterlegten Rechnungsempfänger verschickt.   |

„Festschreiben und senden“ ist nie voreingestellt – du wählst die Stufe je Abo bewusst. Fehlt etwas für den automatischen Versand (bestätigtes Mailkonto, Rechnungs-E-Mail am Kontakt, vollständige Pflichtangaben), bleibt die Rechnung als Entwurf stehen und landet in der Arbeitsliste.

## Verlässlich, auch wenn der Server mal aus war

- **Kein Zeitraum wird doppelt abgerechnet** – das sichert die Datenbank ab, nicht nur der Code. Ändern oder fortsetzen kannst du eine Vorlage jederzeit: Der nächste Termin springt hinter den zuletzt abgerechneten Leistungszeitraum, und ein Lauf oder „Jetzt erzeugen“ für einen schon abgerechneten Zeitraum wird **übersprungen**. Der Lauf steht dann als „Übersprungen“ in der Historie, und ein Hinweis bleibt in der Arbeitsliste, bis du ihn gesehen hast.
- **Verpasste Läufe werden nachgeholt:** Rechnungsdatum ist der Tag der tatsächlichen Erzeugung, der Leistungszeitraum bleibt der planmäßige. Jeder nachgeholte Lauf erscheint in der Arbeitsliste.
- **Lauf-Historie** je Vorlage mit Link zur erzeugten Rechnung; Fehler sind sichtbar und lassen sich wiederholen.
- **Jetzt erzeugen, pausieren, fortsetzen, beenden** – jederzeit.

Eine erzeugte Rechnung ist eine ganz normale Rechnung. Änderungen an der Vorlage wirken nur auf künftige Läufe. Weil sie regelmäßig wiederkehrende Einnahmen sind, greift bei Zahlungen um den Jahreswechsel die [10-Tage-Regel](/ratgeber/zehn-tage-regel) – auch für die Einnahmen.

## Verwandte Seiten

- [Rechnungen](/funktionen/rechnungen)
- [E-Mail-Versand](/funktionen/e-mail-versand)
- Ratgeber: [10-Tage-Regel für wiederkehrende Zahlungen](/ratgeber/zehn-tage-regel)
