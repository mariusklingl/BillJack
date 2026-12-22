// Texts of DocumentViewer that the block cannot know from its caller.
import { createTranslator, defineMessages } from '../../../i18n/index.ts';

export const documentViewerMessages = defineMessages({
  toolbar: 'Dokumentwerkzeuge',
  live: 'Live-Vorschau',
  liveMeta: 'A4 · Seite {page} von {count}',
  pageOf: 'Seite {page} von {count}',
  previous: 'Vorige Seite',
  next: 'Nächste Seite',
  zoomOut: 'Verkleinern',
  zoomIn: 'Vergrößern',
  fit: 'Seitenbreite',
  zoomLevel: '{zoom} %',
  download: 'Herunterladen',
  loading: 'Vorschau wird geladen …',
  errorTitle: 'Die Datei ist da, nur die Vorschau fehlt.',
  errorText: 'Du kannst sie herunterladen und öffnen.',
  reload: 'Erneut laden',
  emptyTitle: 'Noch kein Beleg',
  emptyText: 'PDF, JPG oder PNG, bis 20 MB.',
});

export const documentViewerText = createTranslator(documentViewerMessages);
