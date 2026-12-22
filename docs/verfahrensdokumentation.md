# Verfahrensdokumentation (Muster)

Die GoBD verlangen für jedes System, mit dem Bücher und Aufzeichnungen geführt werden, eine
Verfahrensdokumentation: eine Beschreibung, wie Belege eingehen, erfasst, verarbeitet, aufbewahrt
und gesichert werden. Dieses Dokument ist ein **Muster für den Betrieb von BillJack**. Die Teile,
die das Programm betreffen, sind ausgefüllt und entsprechen dem Stand des Codes. Die Teile, die
deinen Betrieb betreffen, sind mit `«…»` markiert – die musst du selbst ausfüllen.

So nutzt du das Muster:

1. Kopiere die Datei, fülle alle `«…»` aus und streiche, was auf dich nicht zutrifft.
2. Lege die fertige Fassung mit Datum ab (als PDF oder Ausdruck, außerhalb von BillJack oder als
   Beleg-Anhang).
3. Ändert sich deine Arbeitsweise oder ein wesentlicher Teil von BillJack, schreibe eine neue
   Fassung. **Alte Fassungen bleiben aufbewahrt** – zehn Jahre, wie die Unterlagen, die sie
   beschreiben.

> BillJack ist Software, keine Beratung. Das Muster ersetzt weder eine Steuerberatung noch eine
> Prüfung deiner Abläufe. Eine Zertifizierung nach GoBD hat BillJack nicht – die gibt es für
> Software auch nicht von Amts wegen.

---

## 1. Allgemeine Beschreibung

|                                    |                                                                                                                            |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Unternehmen                        | «Name, Rechtsform, Anschrift»                                                                                              |
| Tätigkeit                          | «z. B. freiberufliche Web-Entwicklung»                                                                                     |
| Steuerliche Einordnung             | «Kleinunternehmer nach § 19 UStG / Regelbesteuerung», Gewinnermittlung durch Einnahmenüberschussrechnung (§ 4 Abs. 3 EStG) |
| Verantwortlich für die Buchführung | «Name»                                                                                                                     |
| Weitere Personen mit Zugang        | «Name, Rolle in BillJack (Mitglied / Nur lesen)» oder „keine“                                                              |
| Steuerberatung                     | «Name» oder „keine“                                                                                                        |
| BillJack im Einsatz seit           | «Datum»                                                                                                                    |
| Diese Fassung                      | «Nummer, Datum»                                                                                                            |

**Was mit BillJack gemacht wird:** Kontakte, Angebote, Ausgangsrechnungen (auch wiederkehrende),
Stornos und Korrekturen, Zahlungserinnerungen und Mahnungen, Eingangsbelege, Kontoauszüge,
Zuordnung von Zahlungen zu Rechnungen und Belegen, Kasse und Privatvorgänge, Anlagen und
Abschreibungen, Einnahmenüberschussrechnung und Jahresabschluss.

**Was außerhalb von BillJack geschieht:**

- Zahlungsverkehr: «Bank, Art des Kontos». BillJack hat keinen Zugriff auf das Konto; Kontoauszüge
  werden als Datei aus dem Online-Banking heruntergeladen und importiert.
- Übermittlung an das Finanzamt: «ELSTER / Steuerberatung». BillJack liefert die Werte der
  Anlage EÜR; die Übermittlung selbst geschieht nicht in BillJack.
- «weitere Systeme, z. B. Zeiterfassung, Shop, Zahlungsdienst – mit einem Satz, wie deren Daten in
  BillJack ankommen»

---

## 2. Abläufe (Anwenderdokumentation)

### 2.1 Ausgangsrechnungen

1. Eine Rechnung entsteht als **Entwurf**. Ein Entwurf hat keine Rechnungsnummer und kann frei
   geändert oder verworfen werden.
2. Beim **Festschreiben** prüft BillJack die Pflichtangaben (§ 14 UStG, bei Kleinunternehmern den
   Hinweis nach § 19 UStG), vergibt die nächste Nummer des Nummernkreises ohne Lücke, erzeugt das
   PDF und speichert es mit Prüfsumme (SHA-256). Zusätzlich wird alles, was die Rechnung zeigt
   (Absender, Empfänger, Positionen, Texte), als Momentaufnahme an der Rechnung gespeichert –
   spätere Änderungen an Kontakt oder Firmendaten wirken nicht zurück.
3. Eine festgeschriebene Rechnung kann nicht mehr geändert oder gelöscht werden. Fehler werden
   durch **Storno** (Stornorechnung über den vollen Betrag) oder **Korrektur** (Rechnungskorrektur
   über einen Teilbetrag) berichtigt; beide sind eigene, festgeschriebene Dokumente mit eigener
   Nummer und Verweis auf die ursprüngliche Rechnung.
4. Der **Versand** per E-Mail läuft über «dein Postfach». Die Mail wird im Dialog geprüft und
   ausdrücklich abgeschickt; verschickt wird genau das gespeicherte PDF. Jede versandte Mail steht
   mit Empfänger, Zeitpunkt und Prüfsumme des Anhangs im Versandprotokoll. «Falls genutzt: Für die
   Abo-Rechnungen … ist der automatische Versand eingeschaltet.»
5. **Wiederkehrende Rechnungen** erzeugt BillJack zum Termin aus einer Vorlage – je nach
   Einstellung als Entwurf oder festgeschrieben. «Deine Einstellung.»
6. Der **Zahlungseingang** wird nicht an der Rechnung eingetragen, sondern entsteht aus der
   Zuordnung einer Bankbewegung (Abschnitt 2.4). Offene und überfällige Rechnungen zeigt die
   Arbeitsliste; Erinnerungen und Mahnungen sind eigene Schreiben, die an der Rechnung hängen.

Nummernkreise: «Format, z. B. RE-2026-0001; Startwert bei der Übernahme aus dem alten System».

### 2.2 Eingangsbelege

Belege kommen auf diesen Wegen in BillJack: «zutreffendes stehen lassen»

- **Hochladen** einer Datei (PDF, Bild, E-Rechnung als XML) – auch eines Fotos oder Scans eines
  Papierbelegs.
- **Posteingang:** BillJack liest «Postfach, Ordner» nur lesend und legt Anhänge in den Eingang.
  Im Postfach wird nichts gelöscht oder verschoben.
- **E-Rechnungen** (XRechnung, ZUGFeRD, UBL) werden ausgelesen – beim Hochladen wie im
  Posteingang; maßgeblich ist der strukturierte Datensatz, er bleibt als Originaldatei erhalten.
- **Eigenbeleg**, wenn kein Fremdbeleg vorliegt – mit Datum, Betrag, Empfänger, Anlass und dem
  Grund, warum der Beleg fehlt.

Ablauf:

1. Jede Datei wird beim Eingang unverändert gespeichert, mit Prüfsumme (SHA-256) und
   Eingangszeitpunkt. Beim Lesen wird die Prüfsumme verglichen.
2. Aus der Datei entsteht ein **Beleg-Entwurf**. Vorschläge für Betrag, Datum, Lieferant und
   Kategorie – aus der E-Rechnung oder, wenn eingeschaltet, von einer KI – sind nur Vorschläge:
   Kein Vorschlag wird ohne Sichtprüfung festgeschrieben. «KI-Belegerkennung: eingeschaltet / aus;
   Anbieter …»
3. Beim **Festschreiben** steht fest, zu welcher Kategorie jede Position gehört (die Kategorie
   zeigt auf eine Zeile der Anlage EÜR). Danach ist der Beleg unveränderlich. Berichtigt wird
   durch Storno des Belegs und neue Erfassung.
4. **Papierbelege:** «So werden sie digitalisiert (Gerät, Zeitpunkt), wer das tut, wie die
   Lesbarkeit geprüft wird, und ob das Papier danach vernichtet oder aufbewahrt wird. Wer
   Papierbelege nach dem Scannen vernichten will, braucht genau diese Beschreibung
   (ersetzendes Scannen).»

Zeitnähe: Belege werden «z. B. wöchentlich» erfasst. Zahlungen ohne Zuordnung stehen in der
Arbeitsliste; ab dem elften Tag führt BillJack sie als Warnung. Wird eine Bankbewegung bewusst
nicht zugeordnet („ignorieren“), verlangt BillJack einen Grund; ignorierte Geldeingänge bleiben
an der EÜR und in der Arbeitsliste als Warnung sichtbar.

### 2.3 Kontoauszüge

1. Kontoauszüge werden als CAMT.053- oder CSV-Datei aus dem Online-Banking heruntergeladen
   («Rhythmus, z. B. monatlich») und in BillJack importiert. Die Originaldatei bleibt mit
   Prüfsumme gespeichert.
2. Jede Bewegung bekommt einen Fingerabdruck; eine doppelt importierte Datei erzeugt keine
   doppelten Bewegungen.
3. Importierte Bewegungen sind unveränderlich: Betrag, Datum, Gegenseite und Verwendungszweck
   lassen sich nicht ändern oder löschen.
4. Der **Lückenwächter** zeigt Zeiträume, für die kein Auszug importiert wurde.

### 2.4 Zuordnung

1. Für jede Bewegung schlägt BillJack passende Rechnungen oder Belege vor. Die Zuordnung wird
   von einer Person bestätigt; Teilzahlungen, Sammelzahlungen, Skonto und Kleinbeträge sind
   möglich und werden ausgewiesen.
2. Bewegungen ohne Beleg (Bankgebühren, Privatentnahmen, Einlagen, Steuerzahlungen) werden direkt
   einer Kategorie zugeordnet.
3. Mit der Zuordnung steht fest, in welchem Jahr ein Betrag zählt (Zufluss-/Abflussprinzip,
   § 11 EStG; für regelmäßig wiederkehrende Zahlungen um den Jahreswechsel die Zehn-Tage-Regel).
4. Eine Zuordnung wird nicht geändert: Sie wird **aufgehoben** (die Aufhebung bleibt sichtbar)
   und neu angelegt.

### 2.5 Kasse und Vorgänge außerhalb des Geschäftskontos

«Falls zutreffend.» Barvorgänge werden einzeln je Tag in der Kasse erfasst; der Bestand kann an
keinem Tag negativ werden. Liegt eine Kassenbewegung mehr als zehn Tage zurück, verlangt BillJack
den Grund der Nacherfassung; er steht unveränderlich an der Bewegung. Betriebliche Zahlungen vom
Privatkonto werden als Einlage, private Zahlungen vom Geschäftskonto als Entnahme erfasst.

### 2.6 Anlagen

Wirtschaftsgüter über der Grenze für geringwertige Wirtschaftsgüter werden als Anlage geführt;
BillJack rechnet die Abschreibung je Jahr und führt das Anlagenverzeichnis. «Nutzungsdauern nach
der amtlichen AfA-Tabelle; Besonderheiten.»

### 2.7 Einnahmenüberschussrechnung und Jahresabschluss

1. Die EÜR ergibt sich aus den Zuordnungen des Jahres. Jede Zahl lässt sich bis zur einzelnen
   Bewegung und zum Beleg aufklappen.
2. Vor dem Abschluss zeigt eine Prüfliste, was fehlt (nicht zugeordnete Bewegungen, Entwürfe,
   Lücken in Kontoauszügen, fehlende Abschreibungen). Abschließen lässt sich ein Jahr ab dem 11. Januar des Folgejahres: Bis zum 10. Januar können regelmäßig wiederkehrende Zahlungen noch
   in das alte Jahr gehören (§ 11 EStG).
3. Mit dem **Jahresabschluss** werden die Werte als Momentaufnahme gespeichert und das Jahr
   gesperrt: In einem abgeschlossenen Jahr lässt sich nichts mehr buchen, zuordnen oder aufheben.
4. Die Werte werden «über ELSTER / durch die Steuerberatung» übermittelt.

---

## 3. Technische Beschreibung

**Aufbau.** BillJack ist eine Web-Anwendung, die auf einem eigenen Server läuft: Web-Oberfläche,
Programmschnittstelle (API), ein Hintergrunddienst für Aufgaben und Mailversand, eine
PostgreSQL-Datenbank und eine Dateiablage für Belege und erzeugte PDFs. Der Quelltext ist offen;
die eingesetzte Version steht unter «Version / Commit, Datum des letzten Updates».

**Unveränderbarkeit.** Festgeschriebene Rechnungen, Korrekturen, Belege, importierte
Bankbewegungen, Zuordnungen, Jahresabschlüsse und das Änderungsprotokoll sind in der Datenbank
selbst gesperrt: Regeln in der Datenbank (Trigger) weisen jede Änderung und jedes Löschen ab –
auch dann, wenn das Programm selbst es versuchen würde. Die Anwendung arbeitet mit einem
Datenbankkonto, das diese Regeln nicht abschalten kann.

**Protokoll.** Jede Änderung an Geschäftsdaten und Einstellungen wird mit Zeitpunkt, Person und
Inhalt in ein Protokoll geschrieben. Die Einträge sind über Prüfsummen verkettet: Wird ein Eintrag
nachträglich verändert oder entfernt, fällt das bei der Prüfung der Kette auf (Verlauf → „Protokoll prüfen“, für Inhaber). Anmeldungen und sicherheitsrelevante Ereignisse
werden getrennt aufgezeichnet.

**Nummernkreise.** Rechnungs-, Korrektur- und Angebotsnummern werden fortlaufend und ohne Lücke
beim Festschreiben vergeben; eine Nummer wird nie zweimal vergeben, auch nicht nach einem Storno.
Der Startwert lässt sich frei setzen, solange der Kreis noch keine Nummer vergeben hat; danach
kann die nächste Zahl nur noch erhöht werden. Jede Änderung an einem Nummernkreis verlangt eine
erneute Anmeldung und steht im Protokoll.

**Dateien.** Originaldateien und erzeugte PDFs liegen unverändert in der Dateiablage; zu jeder
Datei sind Größe und Prüfsumme (SHA-256) in der Datenbank gespeichert und werden bei jedem Abruf
verglichen.

**Zugriffsschutz.** Anmeldung mit Passwort (mindestens zwölf Zeichen, Abgleich gegen bekannte
Datenlecks) und zweitem Faktor; erneute Abfrage vor heiklen Aktionen (Postfach-Zugangsdaten,
Nummernkreise, Gesamtexport). Rollen: Inhaber, Mitglied, Nur lesen. Jeder Arbeitsbereich ist in
der Datenbank von den anderen getrennt (Row-Level-Security). Zugangsdaten zu Postfächern und
Schlüssel fremder Dienste sind verschlüsselt gespeichert und werden nie angezeigt.

**Schnittstellen.** «Falls genutzt: API-Token für …, mit den Rechten …; MCP-Anbindung für …;
Webhooks an …» Über ein Token lässt sich nichts ändern, was festgeschrieben ist, und nichts von
dem erreichen, was eine erneute Anmeldung verlangt.

---

## 4. Betrieb

|                  |                                                                                                                        |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Server           | «Anbieter, Standort, Betriebssystem»                                                                                   |
| Erreichbar unter | «Adresse», ausschließlich über HTTPS                                                                                   |
| Betreut von      | «Name»                                                                                                                 |
| Updates          | «Rhythmus; wer sie einspielt». Datenbank-Änderungen bringt jedes Update selbst mit; vor jedem Update läuft ein Backup. |

**Datensicherung.** Datenbank und Dateiablage werden «täglich um … Uhr» verschlüsselt gesichert
(restic) nach «Ziel, z. B. Speicher beim Web-Hoster über SFTP». Aufbewahrt werden «7 tägliche,
4 wöchentliche, 12 monatliche und 10 jährliche» Stände. Das Passwort der Sicherung liegt
«wo – getrennt vom Server». Einmal in der Woche prüft der Backup-Dienst die Sicherung auf
Fehler, einmal im Monat spielt er den letzten Stand zur Probe in eine leere Datenbank zurück.
Das Ergebnis jedes Laufs steht in einer Statusdatei (`sh infra/scripts/backup-status.sh`).
«Wie du von einem fehlgeschlagenen Lauf erfährst und wie oft du den Status ansiehst.»
«Zweite, unabhängige Kopie: …»

**Wiederherstellung.** Der Ablauf steht im Betriebshandbuch (`docs/betrieb.md`, Abschnitt 7
„Wiederherstellung“). «Zuletzt vollständig geprobt am …»

**Ausfall.** «Was du tust, wenn der Server ausfällt: z. B. Rechnungen entstehen erst nach der
Wiederherstellung; es wird nichts außerhalb von BillJack fakturiert.»

---

## 5. Kontrollen

- Arbeitsliste: Zahlungen ohne Beleg, überfällige Rechnungen, Entwürfe und fehlgeschlagene
  Mails – wird «z. B. wöchentlich» durchgesehen. «Falls genutzt: Der Wochenbrief
  erinnert per Mail.»
- Lückenwächter für Kontoauszüge: vor jedem Jahresabschluss ohne offene Lücke.
- Abgleich: Der Endsaldo des importierten Kontoauszugs stimmt mit dem Kontostand der Bank
  überein – geprüft «monatlich / zum Jahresende».
- Stand der Datensicherung (`backup-status.sh`): «z. B. monatlich».
- Prüfung der Protokoll-Kette: «z. B. zum Jahresabschluss».
- Zugänge: Nur die oben genannten Personen haben ein Konto; nicht mehr benötigte Zugänge und
  Token werden entfernt. Die Liste der angemeldeten Geräte wird «bei Anlass» geprüft.

---

## 6. Aufbewahrung und Datenzugriff

**Fristen** (jeweils ab dem Ende des Jahres, in dem die Unterlage entstanden ist):

| Unterlagen                                                                          | Frist    |
| ----------------------------------------------------------------------------------- | -------- |
| Rechnungen, Belege, Kontoauszüge                                                    | 8 Jahre  |
| EÜR-Werte, Jahresabschlüsse, Protokoll, Verfahrensdokumentation, Anlagenverzeichnis | 10 Jahre |
| Geschäftsbriefe (auch versandte Mails)                                              | 6 Jahre  |

BillJack löscht nichts von selbst und lehnt das Löschen festgeschriebener Unterlagen ab.
«Wie du sicherstellst, dass Server und Sicherungen so lange bestehen – z. B. jährlicher
Gesamtexport auf einen zweiten Datenträger.»

**Datenzugriff bei einer Prüfung** (§ 147 Abs. 6 AO):

- **Nur-Lese-Zugang:** ein eigenes Konto mit der Rolle „Nur lesen“ für die Prüferin oder den
  Prüfer.
- **Export je Steuerjahr:** ein ZIP mit allen Daten des Jahres als CSV samt Beschreibung der
  Spalten und allen Originaldateien, mit Prüfsummen.
- **Gesamtexport:** alle Daten des Arbeitsbereichs in offenen Formaten (CSV und JSON) samt
  Dateien – auch für den Wechsel zu einem anderen System.

---

## 7. Änderungen dieser Dokumentation

| Fassung | Datum   | Was sich geändert hat |
| ------- | ------- | --------------------- |
| «1»     | «Datum» | Erste Fassung         |
