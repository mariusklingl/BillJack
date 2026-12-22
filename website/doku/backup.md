---
title: Backup und Wiederherstellung
description: BillJack verschlüsselt sichern mit restic – auf SFTP, FTPS oder ein anderes Ziel –, Wiederherstellung in eine leere Umgebung und automatischer Wiederherstellungstest.
---

# Backup und Wiederherstellung

Rechnungen und Belege musst du über Jahre aufbewahren. Ein Backup, das nie zurückgespielt wurde, ist nur eine Hoffnung – deshalb gehört der Wiederherstellungstest zum Lieferumfang.

## Was gesichert wird

- Die **Datenbank** als `pg_dump` im Custom-Format.
- Das **Dateiverzeichnis** mit allen Belegen und PDFs.

Gesichert wird mit **restic**: verschlüsselt, bevor die Daten den Server verlassen, und dedupliziert. Das Ziel sieht nur verschlüsselte Daten.

## Ziel wählen

Das Ziel stellst du mit `RESTIC_REPOSITORY` ein. Für Webhosting-Speicher eignen sich:

- **SFTP** (bevorzugt), zum Beispiel `sftp:backup@host.example:/billjack`,
- **FTPS** über das rclone-Backend von restic,
- jedes andere Ziel, das restic unterstützt.

Unverschlüsseltes FTP lehnt das Backup-Skript ab, weil dabei das Zugangspasswort im Klartext übertragen würde. Ebenso lehnt es rclone-Ziele ab, bei denen die Zertifikatsprüfung abgeschaltet ist (auch über Umgebungsvariablen), die per `http://` angesprochen werden oder bei denen ein SFTP-Ziel keinen hinterlegten Host-Schlüssel (`known_hosts`) hat.

::: danger Backup-Passwort getrennt aufbewahren
Ohne `RESTIC_PASSWORD` lässt sich kein Backup entschlüsseln. Bewahre es – zusammen mit dem Hauptschlüssel (`SECRETS_MASTER_KEY_V1` und jede ältere Version, solange alte Backups existieren) – getrennt vom Server auf, zum Beispiel offline in einem Passwortmanager.
:::

## Zeitplan

- **Täglich** ein Backup (nach `BACKUP_HOUR_UTC`, Standard 2 Uhr UTC).
- Aufbewahrung: 7 tägliche, 4 wöchentliche, 12 monatliche und 10 jährliche Stände (einstellbar mit `BACKUP_KEEP_DAILY`, `…_WEEKLY`, `…_MONTHLY`, `…_YEARLY`). Danach entfernt der Dienst ältere Stände (`BACKUP_PRUNE=true`); für ein Ziel, das nur Anhängen erlaubt, stellst du `BACKUP_PRUNE=false` ein.
- **Wöchentlich** `restic check` zur Prüfung der Daten im Ziel.
- Jeder Lauf schreibt seinen Status in eine Datei und eine Log-Zeile ohne Geheimnisse. Den Status liest du mit `sh infra/scripts/backup-status.sh`; ein Backup außer der Reihe startet `sh infra/scripts/backup-now.sh`.

## Wiederherstellen

```sh
sh infra/scripts/restore.sh
```

Das Skript stellt in eine **leere** Umgebung wieder her und weigert sich bei einer nicht leeren Datenbank – es sei denn, du bestätigst ausdrücklich mit `--force`.

## Wiederherstellung üben

```sh
sh infra/scripts/restore-test.sh
```

Der Test spielt das letzte Backup in eine Wegwerf-Umgebung ein und vergleicht Zeilenzahlen und Datei-Hashes. Er läuft monatlich per Zeitplan; das Ergebnis steht in der Statusdatei `restore-test.json`, die `sh infra/scripts/backup-status.sh` ausgibt. Eine Seite dafür in der Oberfläche gibt es nicht.

## Unabhängig von BillJack: der Gesamtexport

Zusätzlich zum Backup kannst du jederzeit einen **Gesamtexport** ziehen (**Einstellungen › Export**, nur für Inhaber): je Bereich eine CSV- und eine JSON-Datei, alle Belege und Rechnungs-PDFs und eine Datei mit Prüfsummen als ZIP. Zugangsdaten, Schlüssel und Passwörter sind nie enthalten. Er ist deine Rückversicherung, falls du BillJack einmal nicht mehr nutzt.

Ausführlich – inklusive Schlüsselwechsel und Fehlersuche – steht alles im Betriebshandbuch `docs/betrieb.md` im Repository.
