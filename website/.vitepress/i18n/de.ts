import type { DefaultTheme } from 'vitepress';
import { BASE, REPO_URL } from '../site';

const features: DefaultTheme.SidebarItem[] = [
  {
    text: 'Funktionen',
    items: [
      { text: 'Überblick', link: '/funktionen/' },
      { text: 'Rechnungen', link: '/funktionen/rechnungen' },
      { text: 'Wiederkehrende Rechnungen', link: '/funktionen/wiederkehrende-rechnungen' },
      { text: 'Storno und Korrektur', link: '/funktionen/storno-korrektur' },
      { text: 'Angebote und Mahnwesen', link: '/funktionen/angebote-mahnwesen' },
      { text: 'E-Rechnung', link: '/funktionen/e-rechnung' },
      { text: 'Belege', link: '/funktionen/belege' },
      { text: 'Bank-Import und Zuordnung', link: '/funktionen/bank-import-zuordnung' },
      { text: 'EÜR und Jahresabschluss', link: '/funktionen/euer-jahresabschluss' },
      { text: 'Anlagen', link: '/funktionen/anlagen' },
      { text: 'E-Mail-Versand', link: '/funktionen/e-mail-versand' },
      { text: 'KI-Belegerkennung', link: '/funktionen/ki-belegerkennung' },
      { text: 'API und MCP', link: '/funktionen/api-mcp' },
      { text: 'Sicherheit und GoBD', link: '/funktionen/sicherheit-gobd' },
    ],
  },
];

const docs: DefaultTheme.SidebarItem[] = [
  {
    text: 'Betrieb',
    items: [
      { text: 'Überblick', link: '/doku/' },
      { text: 'Installation', link: '/doku/installation' },
      { text: 'Konfiguration', link: '/doku/konfiguration' },
      { text: 'Erster Start', link: '/doku/erster-start' },
      { text: 'Backup und Wiederherstellung', link: '/doku/backup' },
      { text: 'Update', link: '/doku/update' },
    ],
  },
  {
    text: 'Anbinden',
    items: [
      { text: 'KI einrichten', link: '/doku/ki-einrichten' },
      { text: 'MCP verbinden', link: '/doku/mcp-verbinden' },
      { text: 'API-Einstieg', link: '/doku/api' },
    ],
  },
  {
    text: 'Mitmachen',
    items: [
      { text: 'Entwicklung', link: '/doku/entwicklung' },
      { text: 'Für Entwickler', link: '/doku/fuer-entwickler' },
      { text: 'Häufige Fragen', link: '/doku/faq' },
    ],
  },
];

const guides: DefaultTheme.SidebarItem[] = [
  {
    text: 'Ratgeber',
    items: [
      { text: 'Überblick', link: '/ratgeber/' },
      {
        text: 'Rechnung als Kleinunternehmer',
        link: '/ratgeber/kleinunternehmer-rechnung-pflichtangaben',
      },
      { text: 'Kleinunternehmergrenze', link: '/ratgeber/kleinunternehmergrenze' },
      { text: 'Rechnungskorrektur und Storno', link: '/ratgeber/rechnungskorrektur-storno' },
      { text: 'E-Rechnung für Kleinunternehmer', link: '/ratgeber/e-rechnung-kleinunternehmer' },
      { text: 'EÜR selbst erstellen', link: '/ratgeber/euer-selbst-erstellen' },
      { text: '10-Tage-Regel', link: '/ratgeber/zehn-tage-regel' },
      { text: 'Belege aufbewahren', link: '/ratgeber/belege-aufbewahren' },
      { text: 'GoBD für Selbständige', link: '/ratgeber/gobd-fuer-selbststaendige' },
    ],
  },
];

export const de: DefaultTheme.Config = {
  nav: [
    { text: 'Funktionen', link: '/funktionen/', activeMatch: '^/funktionen/' },
    { text: 'Doku', link: '/doku/', activeMatch: '^/doku/' },
    { text: 'Ratgeber', link: '/ratgeber/', activeMatch: '^/ratgeber/' },
    { text: 'Vergleich', link: '/alternative-zu-cloud-buchhaltung' },
    { text: 'Installieren', link: '/doku/installation' },
  ],
  sidebar: {
    '/funktionen/': features,
    '/doku/': docs,
    '/ratgeber/': guides,
  },
  editLink: {
    pattern: `${REPO_URL}/edit/main/website/:path`,
    text: 'Diese Seite auf GitHub verbessern',
  },
  footer: {
    message: `Open Source unter der AGPL-3.0 · keine Cookies, keine Tracker · <a href="${BASE}impressum">Impressum</a> · <a href="${BASE}datenschutz">Datenschutz</a>`,
    copyright: 'BillJack – selbst gehostete Buchhaltung für Selbständige',
  },
  outline: { level: [2, 3], label: 'Auf dieser Seite' },
  docFooter: { prev: 'Zurück', next: 'Weiter' },
  darkModeSwitchLabel: 'Darstellung',
  lightModeSwitchTitle: 'Helle Darstellung',
  darkModeSwitchTitle: 'Dunkle Darstellung',
  sidebarMenuLabel: 'Menü',
  returnToTopLabel: 'Nach oben',
  langMenuLabel: 'Sprache wählen',
  skipToContentLabel: 'Zum Inhalt springen',
  externalLinkIcon: true,
  notFound: {
    title: 'Seite nicht gefunden',
    quote: 'Diese Adresse gibt es nicht (mehr). Vielleicht hilft die Suche oben weiter.',
    linkLabel: 'Zur Startseite',
    linkText: 'Zur Startseite',
    code: '404',
  },
};

export const deSearch = {
  translations: {
    button: { buttonText: 'Suchen', buttonAriaLabel: 'Suchen' },
    modal: {
      displayDetails: 'Details anzeigen',
      resetButtonTitle: 'Suche zurücksetzen',
      backButtonTitle: 'Suche schließen',
      noResultsText: 'Keine Treffer für',
      footer: {
        selectText: 'auswählen',
        selectKeyAriaLabel: 'Eingabe',
        navigateText: 'navigieren',
        navigateUpKeyAriaLabel: 'Pfeil nach oben',
        navigateDownKeyAriaLabel: 'Pfeil nach unten',
        closeText: 'schließen',
        closeKeyAriaLabel: 'Escape',
      },
    },
  },
};
