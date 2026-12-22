// Texts of the export (SET-12). German, Du-form.
import { createTranslator, defineMessages } from '../../i18n/index.ts';

export const exportMessages = defineMessages({
  pageTitle: 'Export',
  lead: 'Deine Daten gehören dir. Hier packst du sie als ZIP – für dich selbst oder für die Steuerberatung.',
  loading: 'Aufträge werden geladen',
  loadFailed: 'Konnte nicht geladen werden',
  loadFailedText: 'Prüfe deine Verbindung und versuch es noch einmal.',
  retry: 'Erneut versuchen',

  fullTitle: 'Gesamtexport',
  fullDescription:
    'Alle deine Daten: je Bereich eine CSV- und eine JSON-Datei, alle Belege und Rechnungs-PDFs und eine Datei mit Prüfsummen. Zugangsdaten, Schlüssel und Passwörter sind nie enthalten. Das Archiv wird im Hintergrund gebaut und liegt sieben Tage bereit.',
  fullOwnerOnly: 'Den Gesamtexport darf nur die Eigentümerin oder der Eigentümer anstoßen.',
  fullStart: 'Gesamtexport erstellen',

  yearTitle: 'Für die Steuerberatung',
  yearDescription:
    'Ein Jahr als ZIP: EÜR als PDF, Journal der Zuordnungen, Rechnungen und Belege samt Dateien, Anlagenverzeichnis.',
  yearLabel: 'Jahr',
  yearStart: 'Jahresexport erstellen',

  started: 'Export gestartet',
  startedText: 'Das dauert einen Moment. Die Liste unten zeigt, wann er fertig ist.',
  running: 'Läuft schon',
  runningText: 'Für diese Art und dieses Jahr wird gerade ein Archiv gebaut.',
  startFailed: 'Konnte nicht gestartet werden',
  startFailedText: 'Versuch es noch einmal.',

  jobsTitle: 'Deine Exporte',
  jobsLabel: 'Exporte',
  jobsEmpty: 'Noch kein Export',
  jobsEmptyText: 'Starte oben einen Export. Er erscheint hier.',
  colKind: 'Art',
  colRequested: 'Angefordert',
  colState: 'Stand',
  colSize: 'Größe',
  kindFull: 'Gesamtexport',
  kindYear: 'Steuerberatung {year}',
  stateQueued: 'Wartet',
  stateRunning: 'Wird gebaut',
  stateDone: 'Fertig',
  stateFailed: 'Fehlgeschlagen',
  failedBuild: 'Das Archiv konnte nicht gebaut werden. Starte den Export noch einmal.',
  failedTooLarge: 'Das Archiv wäre zu groß. Nimm einen Jahresexport.',
  expired: 'Abgelaufen',
  downloaded: 'Heruntergeladen',
  download: 'Herunterladen',
  downloadFailed: 'Download nicht möglich',
  downloadFailedText: 'Die Adresse war nicht mehr gültig oder das Archiv ist abgelaufen.',
  downloadHint: 'Jedes Archiv lässt sich einmal herunterladen.',
  commandTitle: 'Export',
});

export type ExportMessageKey = keyof typeof exportMessages;

export const exportText = createTranslator(exportMessages);
