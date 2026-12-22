import type { DefaultTheme } from 'vitepress';
import { BASE, REPO_URL } from '../site';

const features: DefaultTheme.SidebarItem[] = [
  {
    text: 'Features',
    items: [
      { text: 'Overview', link: '/en/funktionen/' },
      { text: 'Invoices', link: '/en/funktionen/rechnungen' },
      { text: 'Recurring invoices', link: '/en/funktionen/wiederkehrende-rechnungen' },
      { text: 'Cancellation and correction', link: '/en/funktionen/storno-korrektur' },
      { text: 'Quotes and dunning', link: '/en/funktionen/angebote-mahnwesen' },
      { text: 'E-invoicing', link: '/en/funktionen/e-rechnung' },
      { text: 'Receipts', link: '/en/funktionen/belege' },
      { text: 'Bank import and matching', link: '/en/funktionen/bank-import-zuordnung' },
      { text: 'EÜR and year-end', link: '/en/funktionen/euer-jahresabschluss' },
      { text: 'Fixed assets', link: '/en/funktionen/anlagen' },
      { text: 'Sending by e-mail', link: '/en/funktionen/e-mail-versand' },
      { text: 'AI receipt recognition', link: '/en/funktionen/ki-belegerkennung' },
      { text: 'API and MCP', link: '/en/funktionen/api-mcp' },
      { text: 'Security and GoBD', link: '/en/funktionen/sicherheit-gobd' },
    ],
  },
];

const docs: DefaultTheme.SidebarItem[] = [
  {
    text: 'Operations',
    items: [
      { text: 'Overview', link: '/en/doku/' },
      { text: 'Installation', link: '/en/doku/installation' },
      { text: 'Configuration', link: '/en/doku/konfiguration' },
      { text: 'First start', link: '/en/doku/erster-start' },
      { text: 'Backup and restore', link: '/en/doku/backup' },
      { text: 'Updating', link: '/en/doku/update' },
    ],
  },
  {
    text: 'Integrations',
    items: [
      { text: 'Set up AI', link: '/en/doku/ki-einrichten' },
      { text: 'Connect via MCP', link: '/en/doku/mcp-verbinden' },
      { text: 'API quick start', link: '/en/doku/api' },
    ],
  },
  {
    text: 'Contributing',
    items: [
      { text: 'Development', link: '/en/doku/entwicklung' },
      { text: 'For developers', link: '/en/doku/fuer-entwickler' },
      { text: 'FAQ', link: '/en/doku/faq' },
    ],
  },
];

const guides: DefaultTheme.SidebarItem[] = [
  {
    text: 'Guides',
    items: [
      { text: 'Overview', link: '/en/ratgeber/' },
      {
        text: 'Small-business invoices',
        link: '/en/ratgeber/kleinunternehmer-rechnung-pflichtangaben',
      },
      { text: 'Small-business thresholds', link: '/en/ratgeber/kleinunternehmergrenze' },
      { text: 'Corrections and cancellations', link: '/en/ratgeber/rechnungskorrektur-storno' },
      {
        text: 'E-invoicing for small businesses',
        link: '/en/ratgeber/e-rechnung-kleinunternehmer',
      },
      { text: 'Preparing your EÜR', link: '/en/ratgeber/euer-selbst-erstellen' },
      { text: 'The 10-day rule', link: '/en/ratgeber/zehn-tage-regel' },
      { text: 'Keeping receipts', link: '/en/ratgeber/belege-aufbewahren' },
      { text: 'GoBD for freelancers', link: '/en/ratgeber/gobd-fuer-selbststaendige' },
    ],
  },
];

export const en: DefaultTheme.Config = {
  nav: [
    { text: 'Features', link: '/en/funktionen/', activeMatch: '^/en/funktionen/' },
    { text: 'Docs', link: '/en/doku/', activeMatch: '^/en/doku/' },
    { text: 'Guides', link: '/en/ratgeber/', activeMatch: '^/en/ratgeber/' },
    { text: 'Comparison', link: '/en/alternative-zu-cloud-buchhaltung' },
    { text: 'Install', link: '/en/doku/installation' },
  ],
  sidebar: {
    '/en/funktionen/': features,
    '/en/doku/': docs,
    '/en/ratgeber/': guides,
  },
  editLink: {
    pattern: `${REPO_URL}/edit/main/website/:path`,
    text: 'Improve this page on GitHub',
  },
  footer: {
    message: `Open source under the AGPL-3.0 · no cookies, no trackers · <a href="${BASE}en/impressum">Legal notice</a> · <a href="${BASE}en/datenschutz">Privacy</a>`,
    copyright: 'BillJack – self-hosted bookkeeping for freelancers',
  },
  outline: { level: [2, 3], label: 'On this page' },
  notFound: {
    title: 'Page not found',
    quote: 'This address does not exist (any more). The search above may help.',
    linkLabel: 'Go to the home page',
    linkText: 'Go to the home page',
    code: '404',
  },
  externalLinkIcon: true,
};
