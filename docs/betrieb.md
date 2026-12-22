# Betriebshandbuch

Dieses Handbuch führt dich durch Einrichtung, Update, Backup und Wiederherstellung einer eigenen BillJack-Instanz mit Docker Compose. Jeder Befehl lässt sich kopieren; alle Befehle laufen im Hauptordner des Repositories (`billjack/`). Die englische Fassung mit gleicher Gliederung steht in [operations.md](operations.md).

Alle Domains und Adressen in diesem Handbuch (`billjack.example`) sind Beispiele – deine eigenen Werte stehen ausschließlich in `infra/.env`, nie im Code.

## 1. Überblick

`docker compose -f infra/compose.production.yml up -d` startet alles:

| Dienst     | Aufgabe                                                                                       |
| ---------- | --------------------------------------------------------------------------------------------- |
| `caddy`    | Webserver mit automatischem TLS, liefert die Weboberfläche aus und leitet `/api` an die API   |
| `api`      | HTTP-Schnittstelle (Hono)                                                                     |
| `worker`   | Hintergrunddienst: Mails, Jobs, Ereignisse                                                    |
| `migrate`  | einmalig vor API und Worker: wendet Datenbank-Migrationen an; scheitert sie, startet nichts   |
| `postgres` | PostgreSQL 17, nur im internen Netz erreichbar                                                |
| `backup`   | verschlüsselte Backups (restic) nach Zeitplan, wöchentliche Prüfung, monatlicher Restore-Test |
| `restore`  | Werkzeug für die Wiederherstellung, wird nie von `up` gestartet                               |

**Netze:** Nur `caddy` veröffentlicht Ports (80 und 443). PostgreSQL liegt im internen Netz `backend` ohne Verbindung nach außen. `api`, `worker` und `backup` hängen zusätzlich am Netz `frontend`, weil sie ausgehende Verbindungen brauchen (Mailserver, Backup-Ziel, Passwort-Leck-Prüfung).

**Härtung:** Jeder Container läuft ohne Root-Rechte, mit schreibgeschütztem Dateisystem, ohne Linux-Capabilities (`cap_drop: ALL`) und mit `no-new-privileges`. Image-Versionen sind fest eingetragen. Die Anwendung nutzt zwei Datenbank-Rollen (`billjack_app` ohne Strukturrechte, `billjack_migrator` nur für Migrationen); das Backup nutzt eine dritte, nur lesende (`billjack_backup`). Das Passwort der Migrationsrolle bekommt ausschließlich der Dienst `migrate` – `api` und `worker` sehen es in keiner Betriebsart, und `migrate` sieht umgekehrt keines der App-Geheimnisse. So kann sich Schadcode in API oder Worker nicht als Migrationsrolle anmelden, die als Eigentümerin der Tabellen Trigger abschalten und die Zeilensicherheit umgehen könnte. Die CI prüft das für jede Kombination der Compose-Dateien (`pnpm check:compose`).

**Daten (Docker-Volumes):** `postgres-data` (Datenbank), `billjack-files` (Belege und PDFs), `caddy-data` (Zertifikate), `backup-status` (Statusdateien der Backup-Läufe), `backup-work`, `backup-cache` (Arbeitsdaten des Backups).

## 2. Voraussetzungen

- Linux-Server (Debian/Ubuntu o. Ä.), mindestens 2 GB RAM und Platz für Datenbank, Belege und den Restore-Test (der Restore-Test braucht kurzzeitig noch einmal die Größe von Datenbank-Dump plus Dateien).
- **Docker Engine** und **Docker Compose** ab Version 2.24 (`docker compose version`).
- Eine **Domain oder Subdomain**, deren DNS-A-/AAAA-Eintrag auf den Server zeigt.
- Firewall: **80** (Zertifikatsausstellung und Weiterleitung) und **443** offen, SSH nur mit Schlüssel. Alles andere zu.
- Ein Mailserver für Systemmails (Einladungen, Passwort-Rücksetzung, Sicherheitsmeldungen), TLS ist Pflicht.
- Empfohlen: verschlüsseltes Volume (LUKS) für `/var/lib/docker` und automatische Sicherheitsupdates des Betriebssystems.

```sh
sudo ufw default deny incoming
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw enable
```

> Docker veröffentlicht Ports an `ufw` vorbei. Das ist hier unkritisch, weil nur `caddy` überhaupt Ports veröffentlicht – prüfe es nach dem Start mit `docker ps` (nur `caddy` zeigt Ports).

## 3. Erste Einrichtung

### 3.1 Code holen

```sh
git clone https://github.com/mariusklingl/BillJack.git billjack
cd billjack
```

### 3.2 Umgebung einrichten

```sh
cp infra/.env.production.example infra/.env
chmod 600 infra/.env
```

Öffne `infra/.env` und trage mindestens ein: `BILLJACK_DOMAIN`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`. Jede Variable ist in der Datei erklärt.

### 3.3 Geheimnisse erzeugen

```sh
sh infra/scripts/generate-secrets.sh
```

Das Skript füllt alle leeren Geheimnisse mit starken Zufallswerten (Datenbank-Passwörter, Sitzungsgeheimnis, Hauptschlüssel, Backup-Passwort) – **ohne sie auszugeben**. Vorhandene Werte überschreibt es nie; du kannst es also gefahrlos erneut ausführen.

> **Sichere jetzt `SECRETS_MASTER_KEY_V1` und `RESTIC_PASSWORD` an einem Ort außerhalb des Servers** (Passwortmanager, Ausdruck im Safe). Ohne den Hauptschlüssel sind gespeicherte Postfach-Passwörter nicht mehr lesbar, ohne das Backup-Passwort ist kein Backup lesbar. Auf dem Server liegen sie nur in `infra/.env`.

**Alternative: Docker-Secrets.** Wer die Werte nicht als Umgebungsvariablen im Container haben möchte (`docker inspect` zeigt sie sonst Nutzern mit Docker-Zugriff), legt sie als Dateien ab:

```sh
sh infra/scripts/generate-secrets.sh --docker-secrets
export COMPOSE_FILE=infra/compose.production.yml:infra/compose.docker-secrets.yml
```

Die Dateien liegen in `infra/secrets/` (Ordner nur für dich lesbar, Dateien lesbar, weil die Container unter einem anderen, unprivilegierten Nutzer laufen). In diesem Modus bleiben die Geheimnis-Variablen in `infra/.env` leer; `SMTP_PASSWORD` und weitere Schlüsselversionen trägst du in die Dateien `infra/secrets/smtp_password` bzw. `…/secrets_master_key_v2` ein. Alle folgenden Befehle gelten unverändert – `COMPOSE_FILE` sorgt dafür, dass `docker compose` beide Dateien liest (das Beispiel in diesem Handbuch nennt der Kürze halber nur `-f infra/compose.production.yml`; hast du `COMPOSE_FILE` gesetzt, lass `-f …` weg).

### 3.4 Starten

```sh
docker compose -f infra/compose.production.yml build
docker compose -f infra/compose.production.yml up -d
docker compose -f infra/compose.production.yml ps
```

**Fertige Images statt selbst bauen:** Für jede Version liegen die drei Images in der GitHub Container Registry (amd64 und arm64). Setze in `infra/.env` `BILLJACK_IMAGE_PREFIX=ghcr.io/mariusklingl/billjack` und `BILLJACK_VERSION=<Version>`, hole den passenden Stand (`git checkout v<Version>`) und starte mit `docker compose -f infra/compose.production.yml pull` und `… up -d --no-build` statt `build`. Beim Update genauso: neue Version auschecken, `BILLJACK_VERSION` anheben, `pull`, `up -d --no-build`.

Der erste Bau dauert einige Minuten. Danach holt Caddy das Zertifikat; `ps` zeigt alle Dienste als `healthy` (der Dienst `migrate` steht als `Exited (0)` – das ist richtig).

```sh
curl -sS https://billjack.example/api/v1/health
```

Antwort: `{"status":"ok"}`. Von außen erreichbar ist nur Caddy: `docker ps --format '{{.Names}}\t{{.Ports}}'` zeigt Ports ausschließlich beim Dienst `caddy`.

### 3.5 Ersten Nutzer anlegen

Die Ersteinrichtung ist nur offen, solange es **keinen Nutzer** gibt **und** ein `SETUP_TOKEN` gesetzt ist.

```sh
sh infra/scripts/generate-secrets.sh --setup-token
docker compose -f infra/compose.production.yml up -d
```

Lege das erste Konto an (das Passwort wird verdeckt eingelesen, damit es nicht in der Shell-Historie landet):

```sh
read -rs BJ_PASSWORD
read -rs SETUP_TOKEN
curl -sS https://billjack.example/api/v1/setup \
  -H "Content-Type: application/json" \
  -H "X-Setup-Token: $SETUP_TOKEN" \
  -d "{\"name\":\"Jana Beispiel\",\"email\":\"jana@billjack.example\",\"password\":\"$BJ_PASSWORD\",\"workspaceName\":\"Beispiel Webdesign\"}"
unset BJ_PASSWORD SETUP_TOKEN
```

Melde dich danach im Browser an und richte die Zwei-Faktor-Anmeldung ein. Anschließend **leere `SETUP_TOKEN`** in `infra/.env` (bzw. die Datei `infra/secrets/setup_token`) und starte neu: `docker compose -f infra/compose.production.yml up -d`.

## 4. Hinter einem vorhandenen Reverse-Proxy

Läuft auf dem Server schon ein Proxy (nginx, Traefik, anderer Caddy), der Port 443 besitzt, betreibst du BillJack ohne eigenes TLS auf einem internen Port.

In `infra/.env`:

```sh
BILLJACK_CADDY_MODE=proxy
BILLJACK_TRUSTED_PROXIES=172.18.0.1/32   # Adresse deines Proxys, wie Caddy sie sieht (unten)
TRUST_PROXY_HOPS=2                       # dein Proxy + Caddy
PUBLIC_URL=https://billjack.example      # die Adresse, unter der Nutzer BillJack erreichen
```

Starten mit der zusätzlichen Datei:

```sh
docker compose -f infra/compose.production.yml -f infra/compose.behind-proxy.yml up -d
```

Caddy lauscht dann nur auf `127.0.0.1:8080` (Port änderbar mit `BILLJACK_PROXY_PORT`). Dein Proxy leitet **alles** unter der Domain dorthin weiter und muss `X-Forwarded-For` setzen, `Host` und `X-Forwarded-Proto: https` erhalten und Uploads bis 26 MiB zulassen. Beispiel für einen nginx-Block:

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto https;
    client_max_body_size 26m;
}
```

**Welche Adresse sieht Caddy?** Läuft dein Proxy auf dem Server selbst und verbindet sich mit `127.0.0.1:8080`, kommt die Verbindung bei Caddy nicht von `127.0.0.1` und auch nicht von `docker0` (`172.17.0.1`) an, sondern von der Gateway-Adresse des Compose-Netzes `billjack_frontend` – Docker reicht den Port über `docker-proxy` weiter. Die Adresse zeigt dir nach dem ersten Start:

```sh
docker network inspect billjack_frontend --format '{{range .IPAM.Config}}{{.Gateway}}{{end}}'
```

Trage sie mit `/32` ein (`172.18.0.1` oben ist nur ein Beispiel; legt Docker das Netz neu an, kann sie sich ändern). Läuft dein Proxy selbst als Container, trägst du stattdessen dessen Adresse ein. Die Voreinstellung `private_ranges` schließt beide Fälle ein und ist ebenfalls sicher, weil Port 8080 nur auf `127.0.0.1` veröffentlicht ist.

> **Wichtig für die Begrenzung je IP-Adresse:** Stimmen `BILLJACK_TRUSTED_PROXIES` und `TRUST_PROXY_HOPS` nicht, sieht die Anwendung alle Nutzer unter einer Adresse (oder liest eine vom Client erfundene). Prüfe es nach der Einrichtung mit einem Blick in die Zugriffs-Protokolle der API.

Die Skripte (`restore.sh` usw.) müssen beide Dateien kennen: `export BILLJACK_COMPOSE="docker compose -f infra/compose.production.yml -f infra/compose.behind-proxy.yml"`.

## 5. Backup einrichten

Gesichert werden die Datenbank (`pg_dump` im Custom-Format, aus einem konsistenten Datenbank-Stand zusammen mit den Zeilenzahlen aller Tabellen) und das Dateiverzeichnis mit den Belegen (zusammen mit einer Liste aller SHA-256-Prüfsummen). **restic** verschlüsselt und dedupliziert, bevor etwas den Server verlässt; das Ziel sieht nur verschlüsselte Daten.

Zeitplan (Container-Uhr = UTC): **täglich** nach `BACKUP_HOUR_UTC` (Standard 2 Uhr), **wöchentlich** `restic check` (Sonntag), **monatlich** Restore-Test (am 1.). Schlägt ein Lauf fehl, versucht der Zeitplan es stündlich erneut.

**Aufbewahrung** (Standard, einstellbar mit `BACKUP_KEEP_DAILY/WEEKLY/MONTHLY/YEARLY`): 7 tägliche, 4 wöchentliche, 12 monatliche und 10 jährliche Stände. Die täglichen und wöchentlichen fangen Fehler des letzten Monats auf, die monatlichen die des letzten Jahres. Die jährlichen decken die gesetzlichen Aufbewahrungsfristen ab (bis zu zehn Jahre): So lässt sich auch ein Fehler zurückholen, der erst Jahre später auffällt, etwa bei einer Betriebsprüfung. Gespeicherte Dateien sind unveränderlich und restic dedupliziert, deshalb kosten die zusätzlichen Stände wenig Platz. Die gesetzliche Aufbewahrung (GoBD) erfüllt die laufende Instanz mit ihren unveränderlichen Daten – sie ersetzt kein Backup, denn sie hilft nicht, wenn der Server ausfällt oder die Daten zerstört werden.

Nach jedem Lauf entfernt der Dienst Stände außerhalb dieser Regeln (`BACKUP_PRUNE=true`, Standard), damit ein einfaches Webhosting-Ziel nicht vollläuft. Dafür braucht er am Ziel das Recht zu löschen – was das bei einem übernommenen Server bedeutet und wie du es abstellst, steht in §5.5.

Ziel und Zugang stehen in `infra/.env` (`RESTIC_REPOSITORY`) und im Ordner `infra/backup-credentials/`:

```sh
mkdir -m 700 infra/backup-credentials
```

### 5.1 SFTP (empfohlen für Webhosting-Speicher)

```sh
# Schlüssel erzeugen (ohne Passphrase, nur für das Backup)
ssh-keygen -t ed25519 -N '' -C billjack-backup -f infra/backup-credentials/id_ed25519
# Öffentlichen Schlüssel beim Hoster hinterlegen (authorized_keys), dann den Host-Schlüssel festschreiben:
ssh-keyscan -t ed25519 storage.billjack.example > infra/backup-credentials/known_hosts
ssh-keygen -lf infra/backup-credentials/known_hosts    # Fingerabdruck mit dem des Hosters vergleichen!
```

In `infra/.env`: `RESTIC_REPOSITORY=sftp:backup@storage.billjack.example:/billjack`

Die Container laufen als Nutzer 10001. Er muss die Dateien lesen können:

```sh
sudo chown 10001:10001 infra/backup-credentials/id_ed25519 infra/backup-credentials/known_hosts
sudo chmod 600 infra/backup-credentials/id_ed25519
```

Der Host-Schlüssel wird **strikt** geprüft (kein „beim ersten Mal vertrauen“): Ändert sich der Schlüssel des Ziels, bricht das Backup ab, statt Daten an einen Unbekannten zu schicken.

### 5.2 FTPS über rclone

Reicht der Hoster nur FTP(S) an, nutze restic über rclone. Einfaches, unverschlüsseltes FTP lehnt das Backup ab (das Zugangspasswort ginge im Klartext über das Netz).

```sh
docker compose -f infra/compose.production.yml run --rm --no-deps -it backup rclone obscure -
```

Gib dein FTP-Passwort ein; die Ausgabe (verschleierter Wert) trägst du in `infra/backup-credentials/rclone.conf` ein:

```ini
[billjack-ftps]
type = ftp
host = ftp.billjack.example
user = backup
pass = <verschleierter Wert>
explicit_tls = true
```

In `infra/.env`: `RESTIC_REPOSITORY=rclone:billjack-ftps:billjack-backup` (Datei mit `sudo chown 10001:10001 …` lesbar machen). Fehlt `explicit_tls = true` (oder `tls = true` für implizites FTPS), bricht das Backup mit einer Erklärung ab.

Das Backup prüft **jeden** Eintrag in `rclone.conf` (auch einen, den ein anderer umhüllt, etwa `crypt`) und lehnt ab: Adressen mit `http://` (`url`, `endpoint`, …), abgeschaltete Zertifikatsprüfung (`no_check_certificate`) oder schwache SSH-Verfahren (`insecure_cipher`) und SFTP über rclone ohne festgelegten Host-Schlüssel – dafür gehört `known_hosts_file = /run/backup-credentials/known_hosts` in den Eintrag (§5.1). Ebenso abgelehnt werden Variablen des Dienstes `backup`, die diese Prüfungen umgehen würden (`RCLONE_CONFIG_<NAME>_…`, `…NO_CHECK_CERTIFICATE`, `…INSECURE…`). Schemata zählen unabhängig von Groß- und Kleinschreibung (`REST:HTTP://` ist so unzulässig wie `rest:http://`).

### 5.3 Lokaler Ordner oder anderes Ziel

Für eine zweite Platte oder ein eingebundenes Netzlaufwerk: `RESTIC_REPOSITORY=/backup-target` und `BILLJACK_BACKUP_LOCAL_DIR=/pfad/auf/dem/host` (der Ordner muss für Nutzer 10001 beschreibbar sein: `sudo chown 10001:10001 /pfad/auf/dem/host`). Andere restic-Ziele (`s3:https://…`, `b2:…`, `rest:https://…`) funktionieren ebenfalls, solange sie TLS nutzen; ihre Zugangsdaten ergänzt du als Umgebungsvariablen des Dienstes `backup` (in einer eigenen Compose-Datei, nicht im Repository). Ein zweites, vom Hoster unabhängiges Ziel richtest du als zweite Instanz des Dienstes `backup` mit anderem `RESTIC_REPOSITORY` ein.

### 5.4 Prüfen

```sh
docker compose -f infra/compose.production.yml up -d
sh infra/scripts/backup-now.sh        # ein Lauf sofort
sh infra/scripts/backup-status.sh     # Status aller Aufträge
```

Nach dem Start läuft das erste Backup automatisch (sobald `BACKUP_HOUR_UTC` des Tages erreicht ist). `backup-status.sh` zeigt je Auftrag (`backup`, `check`, `restore-test`) eine Statusdatei:

```json
{
  "job": "backup",
  "state": "ok",
  "lastSuccessAt": "2027-01-15T02:00:07Z",
  "snapshot": "9baa326b",
  "tables": "53",
  "files": "412"
}
```

`state` ist `ok`, `failed`, `running` oder `disabled` (kein Ziel eingestellt). Bei `failed` steht in `reason` ein fester Code (Tabelle in §10). Jede Statusdatei und jede Log-Zeile (`docker compose … logs backup`) ist frei von Passwörtern und Dateinamen.

**Einmalig prüfen:** Führe `sh infra/scripts/restore-test.sh` aus (§7.2) und bewahre das Backup-Passwort getrennt vom Server auf.

### 5.5 Backups gegen Löschen schützen

**Was ein übernommener Server anrichten kann.** Wer Root- oder Docker-Zugriff auf den Server bekommt (oder Code im Backup-Container ausführt), hat alles, was das Backup hat: den SSH-Schlüssel bzw. die rclone-Zugangsdaten zum Ziel und das restic-Passwort. Mit der Standardeinstellung darf dieser Zugang am Ziel auch **löschen** – das Aufräumen alter Stände läuft ja im selben Container. Ein Erpressungsangriff löscht typischerweise zuerst die Backups und verschlüsselt dann den Server. Gegen Plattendefekt, Bedienfehler (`down -v`) oder den Ausfall des Hosters genügt die Standardeinstellung; gegen einen übernommenen Server nicht. (Lesen kann ein Angreifer die Backups mit dem restic-Passwort ohnehin – dagegen hilft keine Einstellung, nur ein sicherer Server.)

**Gehärtete Variante:**

1. **Ein Ziel, das nur Anhängen erlaubt.** Zum Beispiel ein [restic REST-Server](https://github.com/restic/rest-server) mit `--append-only` auf einem anderen Rechner (`RESTIC_REPOSITORY=rest:https://backup.billjack.example/billjack`), oder ein S3-kompatibler Speicher mit Objektsperre (Object Lock im Modus „Compliance“, Frist mindestens so lang wie die Aufbewahrung der täglichen Stände) und einem Zugangsschlüssel ohne Löschrecht. Manche Hoster bieten auch Snapshots des Speichers an, die der Zugang des Servers nicht löschen kann.
2. **`BACKUP_PRUNE=false`** in `infra/.env`. Dann löscht der Container am Ziel nie etwas, und kein Lauf scheitert am fehlenden Löschrecht.
3. **Aufräumen von einem zweiten, vertrauenswürdigen Rechner** mit eigenen Zugangsdaten, die löschen dürfen und nie auf den Server gelangen – etwa monatlich, mit denselben Regeln wie oben:

   ```sh
   restic -r rest:https://backup.billjack.example/billjack forget --prune \
     --host billjack --tag billjack \
     --keep-daily 7 --keep-weekly 4 --keep-monthly 12 --keep-yearly 10
   ```

   Beim REST-Server ist das eine zweite Instanz ohne `--append-only`, die nur von diesem Rechner aus erreichbar ist (oder der Befehl läuft direkt auf dem Speicher-Rechner).

4. **Eine zweite, unabhängige Kopie**: anderer Anbieter, anderer Zugang – zum Beispiel eine zweite Instanz des Dienstes `backup` (§5.3) oder `restic copy` vom vertrauenswürdigen Rechner aus, dazu gelegentlich eine Kopie offline (externe Platte im Schrank).

Auch ein Ziel nur zum Anhängen verhindert nicht, dass ein Angreifer neue, unbrauchbare Stände anhängt. Die alten bleiben aber erhalten – achte deshalb auf Warnungen von Backup und Restore-Test (§5.4) und räume auf dem vertrauenswürdigen Rechner erst auf, wenn du weißt, dass die jüngsten Stände in Ordnung sind.

## 6. Update

Vor jedem Update: ein frisches Backup.

```sh
cd billjack
sh infra/scripts/backup-now.sh
git pull
docker compose -f infra/compose.production.yml build
docker compose -f infra/compose.production.yml up -d
docker compose -f infra/compose.production.yml ps
docker compose -f infra/compose.production.yml logs --tail=50 migrate api
```

Der Dienst `migrate` läuft vor API und Worker; scheitert eine Migration, bleibt die alte API-Version stehen (Drizzle wendet ausstehende Migrationen in einer Transaktion an, die Datenbank bleibt also nicht halb verändert). Lies vor dem Update die Versionshinweise.

**Zurückrollen:** Migrationen gehen nur vorwärts. Der sichere Weg zurück ist: alten Code-Stand holen (`git checkout <vorherige-Version>`), neu bauen und das Backup von vor dem Update einspielen (§7.1, mit `--force`). Wer mehrere Versionen nebeneinander halten will, setzt `BILLJACK_VERSION=<Name>` in `infra/.env` – die Images heißen dann `billjack-app:<Name>`.

Images und Betriebssystem altern: Wiederhole das Update (`build`) regelmäßig, damit neue Basis-Images mit Sicherheitskorrekturen einfließen, und halte Docker und das Betriebssystem aktuell.

## 7. Wiederherstellung

### 7.1 In eine leere Umgebung (neuer Server, Totalausfall)

Voraussetzung: dasselbe `RESTIC_PASSWORD` und dieselben Hauptschlüssel-Versionen (`SECRETS_MASTER_KEY_V…`), die zur Zeit des Backups gesetzt waren (aus deiner Sicherung außerhalb des Servers) sowie der Zugang zum Backup-Ziel.

```sh
git clone https://github.com/mariusklingl/BillJack.git billjack && cd billjack
# infra/.env anlegen (Domain, Ziel, Schlüssel – die alten Werte!), ggf. infra/backup-credentials/ einrichten
docker compose -f infra/compose.production.yml build
docker compose -f infra/compose.production.yml up -d postgres      # nur die Datenbank, noch keine Migration
sh infra/scripts/restore.sh
docker compose -f infra/compose.production.yml up -d
```

`restore.sh` holt den neuesten Stand (oder `--snapshot <ID>`), **prüft vor jeder Änderung** die Datei-Prüfsummen und die Lesbarkeit des Dumps, spielt die Datenbank in einer Transaktion ein, fügt die Dateien hinzu und vergleicht danach Zeilenzahlen aller Tabellen und Datei-Hashes mit dem Backup. Bei einem Unterschied endet es mit Fehler.

**Schutz:** Enthält die Datenbank bereits Tabellen oder das Dateiverzeichnis bereits Dateien, weigert sich das Skript (Exit-Code 3). Mit `--force` ersetzt du den Inhalt bewusst: Web, API und Worker werden dafür angehalten, alle Schemas der Datenbank in **einer** Transaktion ersetzt (bei einem Fehler bleibt der alte Stand erhalten); Dateien werden nur ergänzt, nie überschrieben.

```sh
sh infra/scripts/restore.sh --force --snapshot 2429ebdf
```

### 7.2 Restore-Test

```sh
sh infra/scripts/restore-test.sh
```

Der Test spielt das letzte Backup in eine Wegwerf-Umgebung ein (eigener PostgreSQL-Prozess im Backup-Container, nur über einen Socket erreichbar) und vergleicht Zeilenzahlen und Datei-Hashes. Dein laufendes System bleibt unberührt. Er läuft zusätzlich monatlich automatisch; das Ergebnis steht in `restore-test.json` (`sh infra/scripts/backup-status.sh`). Dateien, die erst nach dem Backup-Start hinzukamen, zählt der Test als `filesAddedLater` – gespeicherte Dateien sind unveränderlich, sie können also nur fehlen, nicht abweichen.

## 8. Schlüssel und Passwörter wechseln

### Hauptschlüssel wechseln

**Hauptschlüssel (`SECRETS_MASTER_KEY_V…`).** Er verschlüsselt die gespeicherten Geheimnisse: Postfach-Passwörter (SMTP, IMAP), den KI-Schlüssel und die Signatur-Geheimnisse der Webhooks. Jedes Geheimnis trägt die Nummer der Schlüsselversion, mit der es versiegelt wurde. Die höchste gesetzte Version versiegelt; jede gesetzte Version öffnet. Wechsle den Schlüssel, wenn er bekannt geworden sein könnte – oder vorsorglich.

1. Neuen Schlüssel erzeugen: `openssl rand -base64 32`
2. Als **nächste** Version eintragen – in `infra/.env` als `SECRETS_MASTER_KEY_V2` (bzw. in `infra/secrets/secrets_master_key_v2`). Die alte Version bleibt vorerst stehen.
3. Neu starten: `docker compose -f infra/compose.production.yml up -d` (API und Worker). Neue Geheimnisse werden ab jetzt mit Version 2 versiegelt, alte bleiben lesbar.
4. Nachsehen, was zu tun ist (ändert nichts):

   ```sh
   docker compose -f infra/compose.production.yml run --rm --no-deps api node src/reseal.ts --check
   ```

   Die Ausgabe nennt je Art (z. B. `delivery.smtp_password`) über alle Arbeitsbereiche: geprüft / veraltet / nicht lesbar – nur Zahlen, nie ein Geheimnis.

5. Neu versiegeln:

   ```sh
   docker compose -f infra/compose.production.yml run --rm --no-deps api node src/reseal.ts
   ```

   Jedes Geheimnis wird mit seiner Version geöffnet und mit der neuesten neu versiegelt, jedes in einer eigenen Transaktion. Ein zweiter Lauf ändert nichts; du kannst ihn jederzeit wiederholen. Im Log steht je Arbeitsbereich eine Zeile mit den Zahlen.

6. Erst wenn `--check` **„0 nicht lesbar“** und **„0 veraltet“** meldet (Exit-Code 0) **und danach ein neues Backup gelaufen ist** (`sh infra/scripts/backup-now.sh`), die alte Version entfernen: die Variable in `infra/.env` leeren (bzw. die Datei `infra/secrets/secrets_master_key_v1` leeren – nicht löschen, Compose erwartet sie). Dann `up -d`.
7. **Bewahre den alten Schlüssel offline auf**, solange ältere Backups existieren: Darin sind die Geheimnisse noch mit der alten Version versiegelt. Wer ein altes Backup einspielt, braucht dazu den alten Schlüssel (danach erneut `reseal`).

Lokal (Entwicklung): `pnpm --filter @billjack/api reseal --check` bzw. `pnpm --filter @billjack/api reseal`.

**„Nicht lesbar“** heißt: Die Version, mit der das Geheimnis versiegelt wurde, ist nicht gesetzt, oder der gespeicherte Wert ist beschädigt. Das Kommando endet dann mit Exit-Code 1 und lässt den Datensatz unverändert; alle anderen werden trotzdem bearbeitet. Abhilfe: die fehlende alte Version wieder eintragen und erneut `reseal` – oder das Geheimnis in den Einstellungen neu eingeben (z. B. Einstellungen → E-Mail → Passwort speichern). Die App selbst antwortet bei einem unlesbaren Geheimnis nur „nicht lesbar“ (beim Postfach und beim KI-Schlüssel als Fehlerhinweis in den Einstellungen) und stürzt nicht ab.

**Davon unberührt:**

- Die **Zwei-Faktor-Geheimnisse und Wiederherstellungscodes** hält die Anmeldung (better-auth) selbst: Die TOTP-Geheimnisse sind mit einem aus `AUTH_SECRET` abgeleiteten Schlüssel verschlüsselt, die Wiederherstellungscodes als mit `AUTH_SECRET` verschlüsselte Liste gespeichert. Sie hängen also an `AUTH_SECRET`, nicht am Hauptschlüssel – `reseal` fasst sie nicht an, und ein Wechsel von `AUTH_SECRET` macht sie unbrauchbar (siehe unten).
- **API-Token** liegen nur als Hash vor; es gibt nichts zu entschlüsseln.
- **Systemmails in der Warteschlange** (Einladungen, Passwort-Links) sind kurzzeitig mit dem Hauptschlüssel versiegelt. Entferne die alte Version nicht in derselben Minute, in der jemand eine Einladung verschickt hat; eine dann nicht mehr lesbare Systemmail schlägt fehl (im Log des Workers) und muss neu ausgelöst werden.
- **Gelöschte Webhooks** werden nicht neu versiegelt (die Datenbank lässt ihre Zeile nicht mehr ändern); sie signieren nichts mehr, ihr altes Geheimnis ist wertlos.

Mehr als drei Versionen: weitere Variablen `SECRETS_MASTER_KEY_V4…` mit eigener Compose-Datei an `api` und `worker` durchreichen – nicht an `migrate`, das keine Schlüssel braucht (der Container-Einstieg liest bis Version 9). Die neue Version muss immer höher sein als jede bisher benutzte.

### Weitere Geheimnisse

**`AUTH_SECRET` nicht ändern.** Es schützt die Zwei-Faktor-Geheimnisse und Wiederherstellungscodes; ein neuer Wert macht alle Zwei-Faktor-Einrichtungen unbrauchbar und beendet alle Sitzungen.

**Datenbank-Passwort einer Rolle ändern:**

```sh
docker compose -f infra/compose.production.yml exec postgres psql -U postgres -d billjack
# im psql:  \password billjack_app     (ebenso billjack_migrator, billjack_backup)
```

Danach den neuen Wert in `infra/.env` (bzw. die Secret-Datei) eintragen und `up -d` ausführen. Die Skripte, die die Rollen anlegen, laufen nur beim allerersten Start der Datenbank.

**Backup-Rolle nachrüsten** (Datenbank vor dem Backup-Dienst angelegt): einmalig

```sh
docker compose -f infra/compose.production.yml exec postgres psql -U postgres -d billjack -c \
  "CREATE ROLE billjack_backup LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS; GRANT pg_read_all_data TO billjack_backup; GRANT CONNECT ON DATABASE billjack TO billjack_backup;"
docker compose -f infra/compose.production.yml exec postgres psql -U postgres -d billjack
# im psql:  \password billjack_backup     – dasselbe Passwort wie DB_BACKUP_PASSWORD
```

## 9. Betrieb im Alltag

```sh
docker compose -f infra/compose.production.yml ps                       # Zustand
docker compose -f infra/compose.production.yml logs --tail=100 -f api   # Protokoll (api, worker, caddy, backup, postgres)
docker compose -f infra/compose.production.yml restart api worker       # Neustart
docker compose -f infra/compose.production.yml down                     # anhalten (Daten bleiben)
```

`down -v` löscht die Volumes – also **alle Daten**. Nie ohne frisches, geprüftes Backup.

Die Protokolle der Container sind auf 5 × 10 MB begrenzt. Zertifikate liegen im Volume `caddy-data`; Caddy erneuert sie selbstständig.

## 10. Fehlersuche

| Beobachtung                                     | Ursache und Abhilfe                                                                                                                                                                                     |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker compose` meldet `Set BILLJACK_DOMAIN …` | In `infra/.env` fehlt eine Pflichtangabe (`BILLJACK_DOMAIN`, `SMTP_HOST`, `SMTP_FROM`).                                                                                                                 |
| Kein Zertifikat, Browser meldet Fehler          | `docker compose … logs caddy`: DNS zeigt nicht auf den Server, Port 80/443 gesperrt, oder das Ausstellungslimit der Zertifizierungsstelle ist erreicht. Mit `BILLJACK_ACME_EMAIL` bekommst du Hinweise. |
| `api` startet nicht, Log nennt Variablen        | Ungültige Einstellung (nur Namen, nie Werte, stehen im Log). Typisch: Beispielwerte noch drin – in Produktion verweigert die API `dev-only`-Werte und `http://`-Adressen.                               |
| `migrate` zeigt `Exited (1)`                    | `docker compose … logs migrate`. Die API startet bewusst nicht. Backup zurückspielen oder Fehler beheben und `up -d`.                                                                                   |
| `worker` startet nicht                          | `SMTP_HOST` fehlt oder ist unvollständig (Systemmail ist in Produktion Pflicht).                                                                                                                        |
| Alle Nutzer teilen ein Anfrage-Limit            | `TRUST_PROXY_HOPS` / `BILLJACK_TRUSTED_PROXIES` falsch (§4).                                                                                                                                            |
| Backup-Status `failed` – `reason` …             | siehe unten                                                                                                                                                                                             |

**Fehlercodes der Backup-Läufe (`reason`):**

| Code                                                                                          | Bedeutung und Abhilfe                                                                                                                                                                                                        |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `repository-not-configured`                                                                   | `RESTIC_REPOSITORY` fehlt.                                                                                                                                                                                                   |
| `restic-password-missing`                                                                     | `RESTIC_PASSWORD` fehlt.                                                                                                                                                                                                     |
| `repository-config-invalid`                                                                   | Ziel unzulässig (einfaches FTP, `http://`, abgeschaltete Zertifikatsprüfung), SFTP-Schlüssel oder `known_hosts` fehlen, rclone-Eintrag fehlt, ohne TLS oder (SFTP) ohne `known_hosts_file` (§5.2). Die Meldung steht im Log. |
| `repository-unreachable`                                                                      | Ziel nicht erreichbar, falsches Passwort, geänderter Host-Schlüssel. Log lesen: `docker compose … logs backup`.                                                                                                              |
| `repository-missing` / `repository-init-failed`                                               | Repository fehlt (beim Restore) bzw. konnte nicht angelegt werden (Rechte am Ziel).                                                                                                                                          |
| `database-password-missing` / `database-unreachable` / `database-snapshot-failed`             | Zugang der Rolle `billjack_backup` prüfen (§8, nachrüsten).                                                                                                                                                                  |
| `database-count-failed` / `database-empty` / `database-dump-failed` / `files-manifest-failed` | Datenbank oder Dateivolume nicht lesbar; Log lesen.                                                                                                                                                                          |
| `restic-backup-failed` / `retention-failed` / `repository-check-failed`                       | Übertragung, Aufräumen oder Prüfung am Ziel fehlgeschlagen (Platz, Sperren: `restic unlock`; Ziel nur zum Anhängen: `BACKUP_PRUNE=false`, §5.5).                                                                             |
| `no-snapshot` / `restic-restore-failed` / `dump-missing` / `dump-unreadable`                  | Kein oder defekter Stand im Repository.                                                                                                                                                                                      |
| `scratch-database-failed` / `scratch-roles-failed`                                            | Restore-Test: zu wenig Platz oder Arbeitsspeicher für die Wegwerf-Datenbank.                                                                                                                                                 |
| `database-restore-failed`, `row-counts-differ`, `file-hashes-differ`                          | Der Stand lässt sich nicht verlustfrei einspielen oder weicht vom Backup ab – **ernst nehmen**, ältere Stände mit `--snapshot` testen.                                                                                       |
| `target-not-empty`                                                                            | Restore in eine nicht leere Umgebung ohne `--force`.                                                                                                                                                                         |
| `prune-setting-invalid`                                                                       | `BACKUP_PRUNE` ist weder `true` noch `false`.                                                                                                                                                                                |

## 11. Bekannte Grenzen

- **Wiederherstellungspunkt:** Die Datenbank wird täglich gesichert (`pg_dump`); ein WAL-Archiv für Wiederherstellung auf den Zeitpunkt (PITR) ist noch nicht eingerichtet. Vor riskanten Schritten `sh infra/scripts/backup-now.sh`.
- **Begrenzung je IP bei Caddy** (grob) gibt es nicht, weil sie ein zusätzliches Caddy-Modul bräuchte; die Anwendung begrenzt fein je Konto und IP.
- **IPv6:** Hat der Server einen AAAA-Eintrag, das Docker-Netz `frontend` aber kein IPv6, nimmt Docker IPv6-Verbindungen über `docker-proxy` an, und Caddy sieht für **alle** IPv6-Clients dieselbe Gateway-Adresse – sie teilen sich dann ein Anfrage-Limit, ein Angreifer über IPv6 kann also die Anmeldung aller IPv6-Nutzer bremsen. Abhilfe: IPv6 für das Netz `frontend` einschalten (`enable_ipv6: true` mit eigenem Subnetz, in einer eigenen Compose-Datei) oder den AAAA-Eintrag weglassen.
- Der Dienst `worker` hat noch keinen echten Gesundheitsendpunkt; der Healthcheck prüft nur, dass der Prozess läuft.
- Die Statusdateien liegen im Volume `backup-status`; die API sieht sie schreibgeschützt unter `/var/lib/billjack/backup-status` (Variable `BACKUP_STATUS_DIR`). Die Anzeige unter Einstellungen › Backup-Status liest sie noch nicht – das folgt mit dem Export-Modul.
- Die Image-Basis (Node, Caddy, PostgreSQL, Alpine) ist auf feste Versionen gepinnt, nicht auf Prüfsummen; aktualisiere sie bewusst.
