---
title: Erster Start – Konto, Zwei-Faktor, Firmenprofil
description: Nach der Installation das erste Konto anlegen, die Zwei-Faktor-Anmeldung einrichten und Firmenprofil, Steuerstatus, Nummernkreise und Postfach einstellen.
---

# Erster Start

Nach der [Installation](/doku/installation) ist BillJack erreichbar, aber noch leer. Die Ersteinrichtung legt das erste Konto an – es verwaltet die Instanz und ist Inhaber des ersten Arbeitsbereichs.

## 1. Ersteinrichtung öffnen

Die Ersteinrichtung ist nur offen, solange es **keinen einzigen Nutzer** gibt **und** in `infra/.env` ein `SETUP_TOKEN` gesetzt ist (mindestens 24 Zeichen). Ohne Token oder mit falschem Token antwortet die Route der API mit „nicht gefunden“ – ein Scanner im Internet erfährt nichts.

```sh
# Einmaligen Wert erzeugen und in infra/.env als SETUP_TOKEN eintragen
sh infra/scripts/generate-secrets.sh --setup-token
docker compose -f infra/compose.production.yml up -d
```

## 2. Erstes Konto anlegen

Am einfachsten im Browser: Öffne `https://billjack.example/setup`, gib deinen Namen, deine E-Mail-Adresse, ein Passwort (mindestens 12 Zeichen), den Namen des Arbeitsbereichs und das Einrichtungs-Token ein. Danach geht es direkt zur Einrichtung der Zwei-Faktor-Anmeldung (Schritt 3).

Dasselbe geht über die API. Das Beispiel liest das Passwort verdeckt ein, damit es nicht in der Shell-Historie landet:

```sh
read -rs BJ_PASSWORD
curl -sS https://billjack.example/api/v1/setup \
  -H "Content-Type: application/json" \
  -H "X-Setup-Token: $SETUP_TOKEN" \
  -d "{\"name\":\"Jana Beispiel\",\"email\":\"jana@billjack.example\",\"password\":\"$BJ_PASSWORD\",\"workspaceName\":\"Beispiel Webdesign\"}"
unset BJ_PASSWORD
```

Danach **entfernst du `SETUP_TOKEN`** aus `infra/.env` und startest neu. Sobald ein Nutzer existiert, ist die Route ohnehin geschlossen.

## 3. Anmelden und Zwei-Faktor einrichten

Melde dich im Browser an (nach der Einrichtung im Browser bist du es schon). Beim ersten Mal richtest du die **Zwei-Faktor-Anmeldung** mit einer Authenticator-App ein und erhältst **Wiederherstellungscodes**. Sie werden nur einmal angezeigt – bewahre sie sicher auf.

## 4. Arbeitsbereich einrichten

Unter **Einstellungen** legst du die Grundlagen fest:

1. **Unternehmen:** Firma, Inhaber, Anschrift, Kontaktdaten, Steuernummer oder USt-IdNr., Logo.
2. **Steuerstatus:** Kleinunternehmer mit Beginn und die Einkunftsart, wie sie dein Finanzamt festgelegt hat. Ohne Steuerstatus lässt sich keine Rechnung festschreiben.
3. **Bankverbindung** für die Rechnungsfußzeile und deine privaten IBANs (unter „Unternehmen“) – damit BillJack Einlagen und Entnahmen erkennt.
4. **Nummernkreise** für Rechnungen, Korrekturen, Kontakte, Produkte und Angebote. Ziehst du von einer anderen Software um, setzt du hier die nächste Nummer – oder unter **Datenübernahme**, wo du auch Kontakte, Produkte und alte Rechnungen aus CSV-Dateien holen kannst.
5. **Briefpapier und Textvorlagen.**
6. **E-Mail-Versand:** dein Postfach für den Rechnungsversand (SMTP und IMAP) – siehe [E-Mail-Versand](/funktionen/e-mail-versand).
7. **Zahlungskonten** unter **Bank**: Bankkonto, Barkasse, „Privat bezahlt“.

## 5. Weitere Personen einladen

Unter **Mitglieder** lädst du weitere Personen per Link ein. Der Link ist 7 Tage gültig, nur einmal einlösbar und an die eingeladene Adresse gebunden. Wer einlädt, wählt die Rolle: Inhaber, Mitarbeit oder Lesen.

## So ist BillJack gegliedert

Die Seitenleiste ordnet die Seiten nach dem, wofür du sie brauchst:

| Gruppe            | Seiten                                             | Wofür                                                               |
| ----------------- | -------------------------------------------------- | ------------------------------------------------------------------- |
| _(oben)_          | Start, Zu erledigen                                | Überblick und alles, was gerade auf dich wartet                     |
| **Verkauf**       | Angebote, Rechnungen, Abos, Mahnwesen, Korrekturen | vom Angebot bis zur bezahlten Rechnung, Storno inklusive            |
| **Belege & Bank** | Belege, Eingang, Bank, Zuordnen                    | Ausgaben erfassen, Kontoauszüge importieren, Zahlungen zuordnen     |
| **Steuern**       | EÜR, Anlagen                                       | Gewinnermittlung, Jahresabschluss und Abschreibungen                |
| **Stammdaten**    | Kontakte, Produkte                                 | was du in Rechnungen und Belegen immer wieder verwendest            |
| **Verwalten**     | Einstellungen, Benachrichtigungen, Verlauf         | Unternehmen, Postfach, API, KI – und das Protokoll aller Änderungen |

Mit **⌘K** (oder Strg+K) springst du von überall zu jeder Seite und suchst über alle Daten.

## Nächste Schritte

- [Backup einrichten](/doku/backup) – bevor die ersten echten Daten entstehen
- [KI einrichten](/doku/ki-einrichten) – optional
