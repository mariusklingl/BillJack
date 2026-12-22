---
title: API, MCP-Server und Webhooks
description: BillJack per HTTP-API und MCP-Server steuern – für Skripte und KI-Assistenten, mit API-Token, Rechten je Token, Protokoll und signierten Webhooks.
---

# API und MCP

BillJack lässt sich von außen bedienen: von deinen Skripten über eine dokumentierte **HTTP-API**, von KI-Assistenten über den eingebauten **MCP-Server**. Beide nutzen dieselben Dienste, Prüfungen und Rechte wie die Oberfläche – es gibt keine zweite Geschäftslogik.

<ScreenFrame name="api-settings" alt="Einstellungen „API und Integrationen“ mit Token-Liste und Rechten" kind="list" />

## API-Token

- Ein Token gehört zu einer Person **und** einem Arbeitsbereich und kann nie mehr als diese Person.
- Es wird **genau einmal** angezeigt; gespeichert wird nur ein Hash.
- **Ablaufdatum** ist Pflicht (Standard 90 Tage, höchstens ein Jahr), Widerruf jederzeit, „zuletzt benutzt“ sichtbar.
- Jedes Token hat eine eigene Begrenzung der Anfragen (300 pro Minute); je Person sind höchstens 20 Token möglich.

### Rechte je Token

| Recht      | erlaubt                                       |
| ---------- | --------------------------------------------- |
| `read`     | lesen (Standard für neue Token)               |
| `draft`    | Entwürfe anlegen und ändern, Belege hochladen |
| `finalize` | festschreiben und stornieren                  |
| `send`     | E-Mails versenden                             |
| `bank`     | Bank-Import und Zuordnung                     |

Einstellungen, Mitglieder, Token, Webhooks, Mail- und KI-Zugangsdaten sowie die Exporte sind **mit einem Token nie erreichbar** – nur mit einer angemeldeten Sitzung. Per Token versendete Mails gehen nur an die Adresse, die am Kontakt hinterlegt ist, oder an dein eigenes Postfach.

## MCP-Server

Über das **Model Context Protocol** verbindest du einen KI-Assistenten mit BillJack. Der Server ist Teil der API (Adresse `/api/v1/mcp`, ohne Sitzung pro Anfrage) und wird mit einem API-Token angemeldet. Er bietet 20 Werkzeuge, unter anderem zum

- Suchen und Anlegen von Kontakten,
- Suchen und Lesen von Rechnungen und Belegen,
- Anlegen und Ändern von Rechnungsentwürfen und Prüfen vor dem Festschreiben,
- **Festschreiben** – nur mit dem Recht `finalize`; die Werkzeugbeschreibung weist auf die Unumkehrbarkeit hin,
- Lesen offener Posten und Bankbewegungen,
- Lesen und Bestätigen von Zuordnungsvorschlägen (Recht `bank`),
- Lesen von Kennzahlen und EÜR-Werten.

Texte aus deinen Daten – Kontaktnamen, Verwendungszwecke, Notizen – gibt der Server als gekennzeichnete Felder zurück. Kein Werkzeug führt etwas aus, das in solchen Texten steht. Jeder Aufruf steht im Protokoll mit Token und Werkzeug.

Anleitung: [MCP verbinden](/doku/mcp-verbinden).

## HTTP-API

- Basis `/api/v1`, JSON, Anmeldung mit `Authorization: Bearer <Token>`; die Beschreibung der Schnittstelle liefert `GET /api/v1/openapi.json`.
- Einheitliches Fehlerformat mit stabilen Codes, Blättern per Cursor.
- `Idempotency-Key` für zustandsändernde Anfragen wie Festschreiben und Senden.
- Geld immer als ganze Cent, Datum als ISO-Text.

Einstieg mit Beispielen: [API-Einstieg](/doku/api).

## Webhooks

Webhooks melden Ereignisse – etwa „Rechnung festgeschrieben“ – an eigene Systeme:

- Ziel-Adresse und Ereignisse je Arbeitsbereich wählbar (bis zu 10 Webhooks); nur `https` auf öffentliche Adressen, Port 443 oder ab 1024, Weiterleitungen werden nicht verfolgt.
- Jede Zustellung ist mit **HMAC-SHA256 signiert** (Kopfzeile `X-BillJack-Signature`).
- Die Nutzlast trägt nur IDs, Beträge und Daten – keine vollständigen Datensätze.
- Zustellung mit bis zu sechs Versuchen (nach 1, 5, 30, 120 und 360 Minuten) und Protokoll; nach 20 Fehlschlägen in Folge pausiert der Webhook und meldet sich in der Oberfläche.
- Ereignisse gibt es für Kontakte, Produkte, Rechnungen (Entwurf, festgeschrieben, bezahlt, storniert, offener Betrag geändert), Korrekturen, Belege und die Bank (Konto, Import, Bewegung). Ein eigenes Ereignis „Zahlung zugeordnet“ gibt es nicht; die Änderung zeigt sich in „bezahlt“ beziehungsweise „offener Betrag geändert“.

## Verwandte Seiten

- [KI-Belegerkennung](/funktionen/ki-belegerkennung)
- [Sicherheit und GoBD](/funktionen/sicherheit-gobd)
