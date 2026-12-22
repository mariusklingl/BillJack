---
title: Häufige Fragen
description: Antworten auf häufige Fragen zu BillJack – Kosten, Kleinunternehmer, Regelbesteuerung, Datensicherheit, KI, Umzug, ELSTER und Steuerberatung.
faq:
  - q: Was kostet BillJack?
    a: Die Software ist kostenlos und Open Source unter der AGPL-3.0. Kosten entstehen nur für deinen Server, eine Domain, ein Backup-Ziel und – wenn du sie nutzt – den KI-Anbieter.
    more: /doku/installation
  - q: Für wen ist BillJack gedacht?
    a: Für Selbständige und kleine Betriebe in Deutschland, die ihren Gewinn per Einnahmenüberschussrechnung ermitteln und die Kleinunternehmerregelung nach § 19 UStG nutzen. Mehrere Personen können in einem Arbeitsbereich mit Rollen zusammenarbeiten.
  - q: Kann ich BillJack mit Umsatzsteuer nutzen?
    a: Noch nicht. Die Regelbesteuerung mit Umsatzsteuer-Ausweis und Voranmeldung ist im Datenmodell vorbereitet, aber noch nicht aktiv. Rechnungen werden heute im Status Kleinunternehmer erstellt. Eine Ausnahme ist die Steuerschuld bei Leistungen ausländischer Anbieter nach § 13b UStG, die BillJack auch für Kleinunternehmer berechnet.
    more: /funktionen/belege
  - q: Ersetzt BillJack meine Steuerberatung?
    a: Nein. BillJack hilft dir, sauber zu buchen und die EÜR vorzubereiten. Für Fragen zu deinem Einzelfall brauchst du eine Steuerberatung oder dein Finanzamt. Deiner Steuerberatung kannst du einen Lesezugang oder einen Jahresexport geben.
  - q: Wo liegen meine Daten?
    a: Auf dem Server, auf dem du BillJack betreibst – sonst nirgends. BillJack sendet keine Telemetrie. Externe Dienste wie ein KI-Anbieter werden nur angesprochen, wenn du sie ausdrücklich einschaltest.
    more: /funktionen/sicherheit-gobd
  - q: Brauche ich die KI?
    a: Nein. Alle Funktionen arbeiten ohne KI. Die KI-Belegerkennung ist optional, standardmäßig aus und nutzt deinen eigenen Schlüssel. E-Rechnungen werden ohnehin ohne KI ausgelesen.
    more: /doku/ki-einrichten
  - q: Kann ich BillJack mit ELSTER verbinden?
    a: BillJack übermittelt nicht selbst an das Finanzamt. Die ELSTER-Übertragungshilfe zeigt die Werte deiner EÜR in der Reihenfolge des Formulars mit Kopier-Knöpfen; die Übermittlung machst du in ELSTER.
    more: /funktionen/euer-jahresabschluss
  - q: Welche Banken werden unterstützt?
    a: Importiert wird eine Datei, kein Bankkonto. Das sind das CSV-Format von N26, der Kontoauszug im Standardformat CAMT.053 (XML) und jede andere CSV-Datei, deren Spalten du einmal zuordnest. Ein direkter Bankabruf ist geplant. Barkasse und privat bezahlte Ausgaben funktionieren unabhängig von der Bank.
    more: /funktionen/bank-import-zuordnung
  - q: Kann ich von einer anderen Buchhaltungssoftware umziehen?
    a: Ja, schrittweise. Nummernkreise setzt du auf den aktuellen Stand, damit deine Rechnungsnummern nahtlos weiterlaufen. Kontakte und Produkte lassen sich per CSV übernehmen, alte Rechnungen als CSV mit den zugehörigen PDFs (Einstellungen › Datenübernahme). Alte Rechnungen und Belege musst du weiter aufbewahren – am besten exportierst du sie vor einer Kündigung vollständig.
  - q: Ist BillJack GoBD-konform?
    a: BillJack setzt die technischen Anforderungen der GoBD um, die eine Software betreffen – Unveränderlichkeit, Nachvollziehbarkeit, Protokoll, Aufbewahrung, Datenzugriff. Ordnungsmäßigkeit hängt aber auch davon ab, wie du arbeitest; dazu gehört eine Verfahrensdokumentation. Eine Zertifizierung hat BillJack nicht.
    more: /ratgeber/gobd-fuer-selbststaendige
  - q: Was passiert, wenn ich BillJack nicht mehr nutzen will?
    a: Du exportierst alles (Einstellungen › Export) – Daten als CSV und JSON plus alle PDFs und Belege und eine Prüfsummen-Datei. Die Formate sind offen und auch ohne BillJack lesbar.
  - q: Wie melde ich eine Sicherheitslücke?
    a: Bitte vertraulich und nicht als öffentliches Issue. Der Meldeweg steht in der Datei SECURITY.md im Repository.
    more: /funktionen/sicherheit-gobd
---

# Häufige Fragen

<FaqList />

Deine Frage fehlt? [Stell sie auf GitHub](__REPO_URL__/issues) oder schlag eine Ergänzung dieser Seite vor.
