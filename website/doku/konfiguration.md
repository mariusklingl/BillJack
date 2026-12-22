---
title: Konfiguration und Umgebungsvariablen
description: Alle Umgebungsvariablen von BillJack – Domain, Datenbank, Schlüssel, Sitzungen, Systemmail, Backup – und welche Einstellungen bewusst in der Oberfläche liegen.
---

# Konfiguration

BillJack wird über **Umgebungsvariablen** in `infra/.env` eingestellt. Instanz-spezifische Angaben – Domain, Absender, Backup-Ziel – stehen ausschließlich dort, nie im Code.

Einstellungen, die zu einem **Arbeitsbereich** gehören – Firmenprofil, Postfach, KI-Schlüssel, Nummernkreise –, nimmst du in der Oberfläche vor, nicht hier.

## Instanz

| Variable                                    | Bedeutung                                                                                                                                               |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BILLJACK_DOMAIN`                           | Domain der Instanz, zum Beispiel `billjack.example`. Caddy holt dafür das Zertifikat.                                                                   |
| `PUBLIC_URL`                                | Öffentliche Adresse, zum Beispiel `https://billjack.example`; wird in Links in Mails verwendet und muss `https` sein. Leer = aus der Domain abgeleitet. |
| `BILLJACK_ACME_EMAIL`                       | Optionale Kontaktadresse für die Zertifizierungsstelle (Ablaufhinweise).                                                                                |
| `BILLJACK_HTTP_PORT`, `BILLJACK_HTTPS_PORT` | Veröffentlichte Ports (Standard 80 und 443).                                                                                                            |
| `BILLJACK_CADDY_MODE`                       | `tls` (Standard: Caddy beendet TLS) oder `proxy` (einfaches HTTP hinter deinem eigenen Reverse-Proxy, siehe [Installation](/doku/installation)).        |
| `BILLJACK_TRUSTED_PROXIES`                  | Nur im Modus `proxy`: Adresse(n) deines Proxys, durch Leerzeichen getrennt.                                                                             |
| `TRUST_PROXY_HOPS`                          | Anzahl der Reverse-Proxys vor der API, die `X-Forwarded-For` ergänzen (Standard `1` = nur Caddy, hinter einem eigenen Proxy `2`).                       |
| `BILLJACK_VERSION`                          | Tag der selbst gebauten Images; nur nötig, wenn du mehrere Versionen nebeneinander hältst.                                                              |
| `LOG_LEVEL`                                 | `debug`, `info`, `warn` oder `error`.                                                                                                                   |

Das Compose-Paket setzt `NODE_ENV=production`. Fehlt die Variable in einer eigenen Umgebung, gilt ebenfalls Produktion – Cookies sind dann `Secure`, und die Schalter für private Adressen (siehe unten) wirken nicht.

## Datenbank

BillJack nutzt drei Datenbank-Rollen: eine für die Anwendung ohne Rechte an der Struktur, eine für Migrationen und eine nur lesende für das Backup. Die Verbindungsadressen baut der Container selbst aus den Passwörtern zusammen – du trägst nur diese ein (`sh infra/scripts/generate-secrets.sh` füllt sie):

| Variable               | Bedeutung                                                                       |
| ---------------------- | ------------------------------------------------------------------------------- |
| `DB_POSTGRES_PASSWORD` | Passwort des Datenbank-Administrators (nur für die Ersteinrichtung der Rollen). |
| `DB_APP_PASSWORD`      | Passwort der Anwendungsrolle (API, Hintergrunddienst).                          |
| `DB_MIGRATOR_PASSWORD` | Passwort der Migrationsrolle – sieht nur der Migrationsschritt.                 |
| `DB_BACKUP_PASSWORD`   | Passwort der lesenden Backup-Rolle.                                             |

Die Variablen `DATABASE_URL` und `DATABASE_MIGRATOR_URL` gibt es nur in der Entwicklungsumgebung (`.env.example`); im Docker-Betrieb setzt sie der Container.

## Schlüssel und Sitzungen

| Variable                | Bedeutung                                                                                                                                                                                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SECRETS_MASTER_KEY_V1` | Hauptschlüssel für gespeicherte Geheimnisse: 32 Zufallsbytes, Base64. Für einen Schlüsselwechsel kommt `SECRETS_MASTER_KEY_V2` hinzu (bis `…_V3` im Compose-Paket) – die höchste gesetzte Version verschlüsselt, jede gesetzte Version öffnet. Siehe unten „Hauptschlüssel wechseln“. |
| `AUTH_SECRET`           | Signiert Sitzungs-Cookies und schützt Zwei-Faktor-Geheimnisse; mindestens 32 Zufallszeichen.                                                                                                                                                                                          |
| `SETUP_TOKEN`           | Öffnet die Ersteinrichtung, solange es noch keinen Nutzer gibt (mindestens 24 Zeichen). Danach entfernen. Leer = Ersteinrichtung gesperrt.                                                                                                                                            |
| `SESSION_IDLE_MINUTES`  | Abmeldung nach dieser Zeit ohne Aktivität (Standard 720).                                                                                                                                                                                                                             |
| `SESSION_MAX_AGE_DAYS`  | Höchstdauer einer Sitzung ab Anmeldung (Standard 14).                                                                                                                                                                                                                                 |
| `PASSWORD_BREACH_CHECK` | `on` prüft neue Passwörter gegen bekannte Datenlecks; dabei verlassen nur die ersten 5 Zeichen eines SHA-1-Hashs den Server. `off` für Instanzen ohne Internetzugang.                                                                                                                 |

Erzeuge Schlüssel mit `sh infra/scripts/generate-secrets.sh` (mit `--setup-token` auch den Einrichtungs-Token) oder einzeln mit `openssl rand -base64 32`. Mit den Beispielwerten aus dem Repository startet die API in Produktion nicht. Wer die Werte nicht als Umgebungsvariablen im Container haben möchte, nutzt Docker-Secrets (`--docker-secrets`, siehe Betriebshandbuch).

### Hauptschlüssel wechseln

Wechsle den Hauptschlüssel, wenn er bekannt geworden sein könnte – oder vorsorglich:

1. Neuen Schlüssel erzeugen (`openssl rand -base64 32`) und als nächste Version eintragen, zum Beispiel `SECRETS_MASTER_KEY_V2`. Die alte Version bleibt vorerst stehen. Neu starten: Neue Geheimnisse werden jetzt mit Version 2 versiegelt, alte bleiben lesbar.
2. `reseal --check` zeigt je Art von Geheimnis, wie viele geprüft, veraltet oder nicht lesbar sind – nur Zahlen, nie ein Geheimnis. `reseal` versiegelt alles mit der neuesten Version neu, jedes Geheimnis in einer eigenen Transaktion; der Lauf lässt sich beliebig wiederholen:

   ```sh
   docker compose -f infra/compose.production.yml run --rm --no-deps api node src/reseal.ts --check
   docker compose -f infra/compose.production.yml run --rm --no-deps api node src/reseal.ts
   ```

3. Erst wenn `--check` „0 nicht lesbar“ und „0 veraltet“ meldet (Exit-Code 0) **und danach ein neues Backup gelaufen ist**, entfernst du die alte Version aus der Konfiguration. Bewahre den alten Schlüssel offline auf, solange ältere Backups existieren – wer sie einspielt, braucht ihn.

Zwei-Faktor-Geheimnisse hängen an `AUTH_SECRET`, nicht am Hauptschlüssel; `reseal` fasst sie nicht an. Die ausführliche Anleitung steht im Betriebshandbuch `docs/betrieb.md`, Abschnitt 8.

## Systemmail

Für Einladungen, Passwort-Rücksetzung und Sicherheitsmeldungen braucht BillJack einen Mailserver. TLS ist Pflicht.

| Variable                     | Bedeutung                                                                                                            |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `SMTP_HOST`, `SMTP_PORT`     | Mailserver für Systemmails (Pflicht in Produktion; Port 587 voreingestellt).                                         |
| `SMTP_USER`, `SMTP_PASSWORD` | Zugang zum Mailserver.                                                                                               |
| `SMTP_FROM`                  | Absender, zum Beispiel `BillJack <no-reply@billjack.example>`.                                                       |
| `MAIL_EXTRA_PORTS`           | Weitere Ports für Postfächer der Arbeitsbereiche neben 465, 587 und 993, durch Komma getrennt (zum Beispiel `2525`). |

Rechnungen verschickst du dagegen aus deinem **eigenen Postfach**, das du in den Einstellungen des Arbeitsbereichs hinterlegst.

## Dateien

Belege und PDFs liegen im Docker-Volume `billjack-files`. Den Pfad (`FILE_STORAGE_DIR`) setzt das Compose-Paket; du stellst ihn nur in der Entwicklungsumgebung ein.

## Backup

| Variable                                                 | Bedeutung                                                                                                                                           |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RESTIC_REPOSITORY`                                      | Ziel der Backups, zum Beispiel `sftp:backup@host.example:/billjack`. Leer = kein Backup.                                                            |
| `RESTIC_PASSWORD`                                        | Passwort, mit dem restic die Backups verschlüsselt. Getrennt vom Server aufbewahren.                                                                |
| `BILLJACK_BACKUP_CREDENTIALS_DIR`                        | Ordner mit Zugangsdaten zum Ziel (SFTP-Schlüssel, `known_hosts`, `rclone.conf` für FTPS).                                                           |
| `BILLJACK_BACKUP_LOCAL_DIR`                              | Ordner auf dem Host für ein lokales Ziel (`RESTIC_REPOSITORY=/backup-target`).                                                                      |
| `BACKUP_HOUR_UTC`                                        | Stunde (UTC) des täglichen Backups (Standard 2).                                                                                                    |
| `BACKUP_CHECK_WEEKDAY`, `BACKUP_RESTORE_TEST_DAY`        | Wochentag der wöchentlichen Prüfung (1 = Montag … 7 = Sonntag) und Tag des monatlichen Wiederherstellungstests.                                     |
| `BACKUP_KEEP_DAILY`, `…_WEEKLY`, `…_MONTHLY`, `…_YEARLY` | Aufbewahrung: Standard 7 tägliche, 4 wöchentliche, 12 monatliche und 10 jährliche Stände.                                                           |
| `BACKUP_PRUNE`                                           | `true` (Standard): der Dienst entfernt Stände außerhalb dieser Regeln. `false`: er löscht am Ziel nie etwas (für Ziele, die nur Anhängen erlauben). |

Details unter [Backup und Wiederherstellung](/doku/backup).

## KI

Den Schlüssel deines KI-Anbieters trägst du **nicht** hier ein, sondern in den Einstellungen des Arbeitsbereichs – verschlüsselt gespeichert, je Arbeitsbereich getrennt. Siehe [KI einrichten](/doku/ki-einrichten).

## Nur Entwicklung

Diese Schalter stehen nur in `.env.example`; das Compose-Paket für den Betrieb reicht sie nicht an die Anwendung weiter, und in Produktion wären sie wirkungslos. Ohne sie sind Ziele im privaten Netz gesperrt.

| Variable                      | Bedeutung                                                                                          |
| ----------------------------- | -------------------------------------------------------------------------------------------------- |
| `AI_ALLOW_PRIVATE_HOSTS`      | Erlaubt für die KI eine Basis-Adresse im privaten Netz (etwa ein lokal betriebenes Modell).        |
| `WEBHOOK_ALLOW_PRIVATE_HOSTS` | Erlaubt Webhook-Empfänger im privaten Netz und, nur dort, ohne https.                              |
| `MAIL_ALLOW_PRIVATE_HOSTS`    | Erlaubt Postfächer auf privaten Adressen und ohne Verschlüsselung (für einen lokalen Mail-Fänger). |

::: info Vollständige Liste
Die maßgebliche, kommentierte Liste steht in `infra/.env.production.example` im Repository. Weicht diese Seite davon ab, gilt die Datei.
:::
