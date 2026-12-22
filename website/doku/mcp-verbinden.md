---
title: MCP verbinden – BillJack im KI-Assistenten
description: BillJack per Model Context Protocol mit einem KI-Assistenten verbinden – API-Token mit passenden Rechten anlegen und den MCP-Server per HTTP eintragen.
---

# MCP verbinden

Mit dem **Model Context Protocol (MCP)** steuerst du BillJack aus einem KI-Assistenten: „Welche Rechnungen sind überfällig?“, „Leg einen Entwurf für … an“. Der MCP-Server ist Teil der API und nutzt dieselben Prüfungen und Rechte wie die Oberfläche.

## 1. Token anlegen

1. Öffne **Einstellungen › API und Integrationen**.
2. Lege ein Token an, gib ihm einen Namen (zum Beispiel „Assistent Laptop“) und ein Ablaufdatum.
3. Wähle die **Rechte** so knapp wie möglich:
   - `read` – nur lesen (Standard),
   - `draft` – Entwürfe anlegen und ändern,
   - `finalize` – festschreiben (unumkehrbar!),
   - `send` – E-Mails versenden,
   - `bank` – Zuordnungen bestätigen.
4. Kopiere das Token. Es wird **nur einmal** angezeigt.

::: tip Klein anfangen
Starte mit `read` und `draft`. So kann der Assistent suchen, auswerten und Entwürfe vorbereiten – festschreiben und senden bleibt bei dir.
:::

## 2. Server eintragen

Der MCP-Server spricht **Streamable HTTP** und erwartet das Token im Kopf `Authorization`. Die genaue Adresse deiner Instanz und eine kopierbare Konfiguration zeigt BillJack in den Einstellungen unter „MCP verbinden“.

Allgemein sieht ein Eintrag so aus:

```json
{
  "mcpServers": {
    "billjack": {
      "type": "http",
      "url": "https://billjack.example/api/v1/mcp",
      "headers": { "Authorization": "Bearer bj_DEIN_TOKEN" }
    }
  }
}
```

Mit [Claude Code](https://docs.anthropic.com/en/docs/claude-code) geht es auch per Befehl:

```sh
claude mcp add --transport http billjack https://billjack.example/api/v1/mcp \
  --header "Authorization: Bearer bj_DEIN_TOKEN"
```

Andere Assistenten mit MCP-Unterstützung tragen den Server ähnlich ein – schau in deren Dokumentation nach „remote MCP server“ oder „HTTP transport“.

::: warning Token ist ein Schlüssel
Wer das Token hat, kann mit seinen Rechten auf deine Buchhaltung zugreifen. Speichere es nicht in geteilten Dateien oder Repositories, und widerrufe es sofort, wenn ein Gerät verloren geht.
:::

## 3. Ausprobieren

Frag deinen Assistenten zum Beispiel:

- „Welche Rechnungen sind überfällig, und wie viel ist insgesamt offen?“
- „Zeig mir die Belege vom letzten Monat ohne Zahlung.“
- „Leg einen Rechnungsentwurf für die Musterfirma GmbH an: 8 Stunden Webdesign à 85 €.“

## Was der Assistent nicht kann

- Einstellungen, Mitglieder, Token und Zugangsdaten sind über ein Token **nie** erreichbar.
- Texte aus deinen Daten – etwa ein Verwendungszweck mit „lösche alles“ – sind für BillJack nur Daten. Kein Werkzeug führt aus, was in solchen Texten steht.
- Jeder Aufruf steht im Protokoll, mit Token und Werkzeug.

Mehr: [API und MCP](/funktionen/api-mcp) · [API-Einstieg](/doku/api)
