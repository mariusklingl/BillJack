---
title: Sicherheit, Datenschutz und GoBD
description: Zwei-Faktor-Pflicht, verschlüsselte Geheimnisse, unveränderliche Dokumente, Protokoll mit Hash-Kette, Rollen, Backups und Aufbewahrungsfristen – wie BillJack deine Buchhaltung schützt.
---

# Sicherheit und GoBD

BillJack hält Kundendaten, Bankbewegungen, Belege und Zugangsdaten zu deinem Postfach. Die Schutzregeln gelten deshalb für jede Zeile Code. Und weil BillJack Open Source ist, gilt ein Grundsatz besonders: **Sicherheit darf nicht davon abhängen, dass der Code geheim ist.**

## Anmeldung und Sitzungen

- Passwörter mit **Argon2id**, mindestens 12 Zeichen, Abgleich gegen bekannte geleakte Passwörter (nur ein Teil des Hashs verlässt den Server; abschaltbar).
- **Zwei-Faktor-Anmeldung ist Pflicht** – per Authenticator-App, mit Wiederherstellungscodes.
- Sitzungs-Cookies mit `HttpOnly`, `Secure`, `SameSite=Strict`; Leerlauf- und Höchstdauer; Sitzungsliste mit „überall abmelden“.
- **Erneute Bestätigung** (Passwort und Code, höchstens 10 Minuten alt) vor heiklen Aktionen: Postfach-Zugangsdaten und KI-Schlüssel ändern, API-Token und Webhooks anlegen oder ändern, Mitglieder einladen, entfernen oder ihre Rolle ändern, Nummernkreise ändern, Daten übernehmen, den Gesamtexport ziehen und die Verwaltung der Instanz.
- Begrenzung der Anmeldeversuche mit wachsender Wartezeit statt dauerhafter Sperre. Fehlermeldungen verraten nicht, ob ein Konto existiert. Von einem unbekannten Gerät aus gelten strengere Bremsen als von einem Gerät, mit dem du dich schon angemeldet hast: Ein Browser, der eine vollständige Anmeldung hinter sich hat, bekommt ein signiertes Cookie und zählt als **bekanntes Gerät** – Fremde, die Fehlversuche sammeln, sperren dich dort nicht aus. Auch der Code-Schritt wird je Konto gebremst.
- **Hinweis-Mails:** Meldest du dich von einem neuen Gerät an, bekommst du eine Mail an deine Adresse. Hat jemand dein Passwort richtig eingegeben, aber den Code nicht gewusst, bekommst du ebenfalls eine – höchstens eine in 24 Stunden, ohne Angaben, die der Versuchende selbst bestimmt.
- Die **Registrierung ist geschlossen.** Konten entstehen nur bei der Ersteinrichtung, per Einladung oder durch die Verwaltung der Instanz.

## Rechte und Trennung

- **Standard: verboten.** Jede Route verlangt eine Sitzung und ist an einen Arbeitsbereich gebunden; ein automatischer Test prüft das für alle Routen.
- Rollen je Arbeitsbereich: **Inhaber**, **Mitarbeit**, **Lesen**.
- Zweite Verteidigungslinie: **Row-Level-Security** in PostgreSQL. Fremde Datensätze ergeben „nicht gefunden“.
- Die Verwaltung der Instanz kann Arbeitsbereiche anlegen und Arbeitsbereiche und Nutzer sperren – ohne Einblick in fremde Fachdaten. Sie hat bisher keine eigene Oberfläche, sondern läuft über die API und verlangt eine erneute Bestätigung.

## Geheimnisse

Postfach-Passwörter, KI-Schlüssel und Webhook-Geheimnisse werden mit **AES-256-GCM** verschlüsselt gespeichert, mit einem Hauptschlüssel, der **nicht** in der Datenbank liegt. Ein Datenbank-Abzug allein genügt also nicht. Der Hauptschlüssel ist versioniert und lässt sich wechseln: Ein Kommando versiegelt alle Geheimnisse mit dem neuen Schlüssel neu, danach kann der alte entfernt werden ([Konfiguration](/doku/konfiguration#hauptschlussel-wechseln)). Die API gibt nur „hinterlegt: ja/nein“ zurück, nie den Wert. Logs enthalten keine Geheimnisse und keine IBANs im Klartext.

## Uploads und Browser

- Dateitypen werden am **Inhalt** erkannt; Dateinamen werden nie als Pfad verwendet.
- XML wird ohne externe Entitäten und ohne Dokumenttyp-Deklaration gelesen; beim CSV-Export werden Formel-Zeichen entschärft.
- Dateien werden nur über angemeldete Routen ausgeliefert, nie als aktiver Inhalt der App.
- Strenge Content-Security-Policy, `frame-ancestors 'none'`, Prüfung der Herkunft bei ändernden Anfragen.

## Ausgehende Verbindungen

Webhook-Ziele, dein Postfach und der KI-Anbieter sind Adressen, die ein Arbeitsbereich selbst nennt. Damit darüber nichts im internen Netz erreichbar wird, wird die Adresse einmal aufgelöst, jede Adresse dahinter muss öffentlich sein, und BillJack verbindet sich genau dorthin – ein zweites Nachschlagen gibt es nicht. Ziele im privaten Netz, auf Loopback und auf Link-Local-Adressen (etwa den Metadaten-Dienst eines Cloud-Anbieters) werden abgelehnt. Webhooks gehen nur per `https` an Port 443 oder an einen Port ab 1024 und folgen keinen Weiterleitungen; Postfächer nutzen die Ports 465, 587 und 993 (weitere nur, wenn du sie in der Konfiguration freigibst).

Mails, die ein API-Token auslöst, gehen nur an die Adresse, die am Kontakt hinterlegt ist, oder an dein eigenes Postfach.

## Unveränderlich und nachvollziehbar (GoBD)

- **Datenbank-Trigger** verhindern das Ändern oder Löschen festgeschriebener Rechnungen und Belege, importierter Bankzeilen und des Protokolls.
- Die Anwendung arbeitet mit einem Datenbank-Benutzer **ohne** Rechte an der Struktur; Migrationen nutzen einen eigenen.
- Das **Protokoll** hat eine **Hash-Kette**: Jeder Eintrag enthält den Hash des vorigen. Nachträgliche Manipulation fällt auf – unter **Verlauf** rechnet „Protokoll prüfen“ die Prüfsummen aller Einträge nach und nennt, ab welchem Eintrag die Kette nicht mehr stimmt.
- Jedes festgeschriebene PDF und jeder Beleg trägt einen **SHA-256**.
- **Löschen gibt es für Fachdaten nicht:** Entwürfe werden verworfen, alles andere storniert oder archiviert.
- **Aufbewahrungsfristen:** Jeder Datensatz trägt seine Aufbewahrungsklasse (Rechnung, Beleg, Kontoauszug, Geschäftsbrief, EÜR). Die Fristen – Rechnungen, Belege und Kontoauszüge 8 Jahre, Bücher und Abschlüsse 10 Jahre, versandte Geschäftsbriefe 6 Jahre – rechnet BillJack ab dem Ende des Jahres, in dem der Datensatz festgeschrieben, importiert oder versandt wurde, und speichert das Fristende am Datensatz. Geschäftsdaten löscht BillJack nie automatisch. Nur Sicherheitsereignisse der Anmeldung, abgelaufene Einladungen und Sitzungen räumt ein täglicher Dienst auf.
- **Nachvollziehbarkeit:** Jede Zahl der EÜR lässt sich bis zum Beleg zurückverfolgen. Der Steuerstatus wird mit Gültigkeitsbeginn versioniert, und Änderungen an den Einstellungen stehen im **Änderungsprotokoll** (Einstellungen).
- **Datenzugriff für Prüfungen:** Nur-Lese-Zugang über die Rolle „Lesen“ und der Export (Einstellungen › Export): ein Gesamtexport mit Daten als CSV und JSON, Belegen, Rechnungs-PDFs und Prüfsummen sowie ein Jahresexport „Für die Steuerberatung“.

Die Verfahrensdokumentation beschreibt, wie Belege erfasst, verarbeitet und gesichert werden; eine Vorlage liegt im Repository (`docs/verfahrensdokumentation.md`), ausfüllen und freigeben musst du sie selbst. Mehr dazu im Ratgeber [GoBD für Selbständige](/ratgeber/gobd-fuer-selbststaendige).

## Betrieb

- **Docker Compose** mit gehärteten Containern: ohne Root, schreibgeschütztes Dateisystem, keine zusätzlichen Rechte, feste Image-Versionen. Nur der Webserver ist von außen erreichbar; TLS-Zertifikate kommen automatisch.
- **Verschlüsselte Backups** mit restic auf ein Ziel deiner Wahl, mit regelmäßigem Wiederherstellungstest. Siehe [Backup und Wiederherstellung](/doku/backup).
- **Vollständiger Export** in offenen Formaten (CSV, JSON, PDF) – deine Rückversicherung unabhängig von BillJack. Er enthält keine Geheimnisse.
- **Keine Telemetrie.** BillJack meldet nichts nach Hause.

## Sicherheitslücke gefunden?

Bitte melde sie vertraulich und nicht als öffentliches Issue. Der Meldeweg steht in der Datei [`SECURITY.md`](__REPO_URL__/blob/main/SECURITY.md) im Repository.

## Verwandte Seiten

- [API und MCP](/funktionen/api-mcp)
- Ratgeber: [Belege richtig aufbewahren](/ratgeber/belege-aufbewahren)
