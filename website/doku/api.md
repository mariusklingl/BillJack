---
title: API-Einstieg
description: Die HTTP-API von BillJack – Anmeldung mit API-Token, Fehlerformat, Blättern, Idempotenz und erste Beispiele mit curl.
---

# API-Einstieg

Alles, was die Oberfläche kann, läuft über die HTTP-API unter `/api/v1`. Für Skripte und Integrationen meldest du dich mit einem **API-Token** an.

## Token

Lege unter **Einstellungen › API und Integrationen** ein Token mit den nötigen Rechten an (`read`, `draft`, `finalize`, `send`, `bank`). Es wird nur einmal angezeigt. Details: [API und MCP](/funktionen/api-mcp#api-token).

```sh
export BILLJACK_URL=https://billjack.example
export BILLJACK_TOKEN=bj_DEIN_TOKEN
```

## Erste Anfrage

Überfällige Rechnungen, 20 pro Seite:

```sh
curl -sS "$BILLJACK_URL/api/v1/invoices?tab=overdue&limit=20" \
  -H "Authorization: Bearer $BILLJACK_TOKEN"
```

Listen antworten mit `items` und – solange es weitere Seiten gibt – `nextCursor`. Die nächste Seite holst du mit `?cursor=<nextCursor>`.

```json
{
  "items": [
    {
      "id": "…",
      "number": "RE-1042",
      "recipientName": "Musterfirma GmbH",
      "openCents": 68000,
      "isOverdue": true
    }
  ],
  "nextCursor": "…"
}
```

## Konventionen

- **JSON** rein und raus; jede Anfrage und jede Antwort wird gegen ein Schema geprüft.
- **Geld** immer als ganze Cent (`68000` = 680,00 €), **Datum** als ISO-Text (`2027-01-15`), Zeitpunkte in UTC.
- **Zustandswechsel** sind eigene Aktionen, etwa `POST /api/v1/invoices/{id}/finalize` – es gibt kein freies Überschreiben eines Status.
- **Idempotenz:** Zustandsändernde Anfragen akzeptieren einen `Idempotency-Key`. Schickst du dieselbe Anfrage mit demselben Schlüssel erneut, passiert sie nur einmal – wichtig für Festschreiben und Senden.

```sh
curl -sS -X POST "$BILLJACK_URL/api/v1/invoices/$INVOICE_ID/finalize" \
  -H "Authorization: Bearer $BILLJACK_TOKEN" \
  -H "Idempotency-Key: $(uuidgen)" \
  -H "Content-Type: application/json" \
  -d '{}'
```

## Fehler

Fehler kommen in einem einheitlichen Format mit stabilem Code:

```json
{
  "error": {
    "code": "RULE_VIOLATION",
    "message": "…",
    "details": { "rule": "R-KU-08" }
  }
}
```

| Status | Code                     | Bedeutung                                                                   |
| ------ | ------------------------ | --------------------------------------------------------------------------- |
| 400    | `VALIDATION_FAILED`      | Eingabe passt nicht zum Schema; betroffene Felder unter `details.issues`    |
| 401    | `UNAUTHENTICATED`        | kein oder ungültiges Token                                                  |
| 403    | `FORBIDDEN`              | dem Token fehlt das nötige Recht                                            |
| 404    | `NOT_FOUND`              | nicht gefunden – auch bei Datensätzen eines anderen Arbeitsbereichs         |
| 409    | `CONFLICT`, `IMMUTABLE`  | der Zustand erlaubt die Aktion nicht, etwa bei festgeschriebenen Dokumenten |
| 409    | `IDEMPOTENCY_KEY_REUSED` | derselbe `Idempotency-Key` mit einer anderen Anfrage                        |
| 422    | `RULE_VIOLATION`         | eine Fachregel verbietet es; `details.rule` nennt die Regel                 |
| 429    | `RATE_LIMITED`           | zu viele Anfragen; `details.retryAfterSeconds` sagt, wann es weitergeht     |

## Webhooks

Statt regelmäßig abzufragen, kann BillJack dich benachrichtigen. Jede Zustellung trägt die Kopfzeile `X-BillJack-Signature` – ein HMAC-SHA256 über Zeitstempel und Körper mit dem Geheimnis, das beim Anlegen des Webhooks einmal angezeigt wird. Prüfe die Signatur, bevor du der Nachricht vertraust.

## Vollständige Referenz

Die vollständige Beschreibung aller Routen steht in `docs/api.md` im Repository; die laufende Instanz liefert zusätzlich eine maschinenlesbare Beschreibung unter `/api/v1/openapi.json`.
