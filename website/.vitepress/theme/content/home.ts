// Texts of the landing page in both languages. Every claim here is listed with its plan ID in
// website/FEATURE-CLAIMS.md.
import type { IconName } from '../icons';

export interface HomeContent {
  hero: {
    eyebrow: string;
    title: string;
    titleAccent: string;
    lead: string;
    primary: { text: string; link: string };
    secondary: string;
    facts: string[];
    screenAlt: string;
  };
  benefits: {
    title: string;
    intro: string;
    items: { icon: IconName; title: string; text: string }[];
  };
  flow: {
    title: string;
    intro: string;
    steps: {
      kicker: string;
      title: string;
      text: string;
      points: string[];
      link: { text: string; href: string };
      screen: {
        name: string;
        alt: string;
        kind: 'dashboard' | 'list' | 'editor' | 'split' | 'report';
      };
    }[];
  };
  grid: {
    title: string;
    intro: string;
    items: { icon: IconName; title: string; text: string; href: string }[];
    more: { text: string; href: string };
  };
  quickstart: {
    title: string;
    intro: string;
    commands: string;
    note: string;
    copy: string;
    copied: string;
    link: { text: string; href: string };
  };
  fit: {
    title: string;
    yesTitle: string;
    yes: string[];
    noTitle: string;
    no: string[];
  };
  security: {
    title: string;
    intro: string;
    items: { icon: IconName; title: string; text: string }[];
    link: { text: string; href: string };
  };
  ai: {
    title: string;
    intro: string;
    points: { title: string; text: string }[];
    chat: { user: string; tool: string; result: string; note: string };
    links: { text: string; href: string }[];
  };
  compare: { title: string; intro: string; link: { text: string; href: string } };
  open: {
    title: string;
    text: string;
    star: string;
    contribute: { text: string; href: string };
    license: string;
  };
}

const quickstartCommands = `git clone https://github.com/__REPO__.git billjack && cd billjack
cp infra/.env.production.example infra/.env     # Domain und Absender eintragen
sh infra/scripts/generate-secrets.sh              # starke Schlüssel erzeugen
docker compose -f infra/compose.production.yml build
docker compose -f infra/compose.production.yml up -d`;

export const homeDe: HomeContent = {
  hero: {
    eyebrow: 'Open Source · selbst gehostet · für Kleinunternehmer',
    title: 'Buchhaltung für Selbständige –',
    titleAccent: 'auf deinem eigenen Server.',
    lead: 'Rechnungen schreiben, Belege erfassen, Bankumsätze zuordnen und die EÜR vorbereiten: BillJack bündelt deine Buchhaltung an einem Ort, ohne Abo und ohne dass deine Zahlen fremde Server sehen.',
    primary: { text: 'Jetzt installieren', link: '/doku/installation' },
    secondary: 'Auf GitHub ansehen',
    facts: ['AGPL-3.0', 'Docker Compose', 'KI optional', 'MCP-Server'],
    screenAlt: 'Übersicht von BillJack mit Gewinn, offenen Rechnungen und Kleinunternehmer-Wächter',
  },
  benefits: {
    title: 'Weniger Buchhaltung, mehr Gewissheit',
    intro:
      'BillJack ist für die kurzen, wiederkehrenden Handgriffe gebaut – und dafür, dass am Jahresende jede Zahl stimmt.',
    items: [
      {
        icon: 'match',
        title: 'Zuordnen in Sekunden',
        text: 'Ein Arbeitsplatz für Zahlungen und Belege: Vorschläge mit Begründung, vollständig per Tastatur, sichere Treffer mit einem Klick bestätigt.',
      },
      {
        icon: 'lock',
        title: 'Festgeschrieben heißt festgeschrieben',
        text: 'Rechnungen werden vor dem Festschreiben geprüft, bekommen eine lückenlose Nummer und sind danach unveränderlich. Korrigiert wird per Storno.',
      },
      {
        icon: 'server',
        title: 'Deine Daten, dein Server',
        text: 'Du betreibst BillJack selbst – zu Hause, auf einem gemieteten Server oder im Firmennetz. Vollständiger Export jederzeit, in offenen Formaten.',
      },
      {
        icon: 'sparkle',
        title: 'KI, wenn du willst',
        text: 'Belege per KI auslesen lassen – mit deinem eigenen Schlüssel, einzeln einschaltbar, immer nur als Vorschlag. Ausgeschaltet verlässt nichts das System.',
      },
    ],
  },
  flow: {
    title: 'Vom Beleg bis zur EÜR',
    intro:
      'Ein durchgehender Ablauf statt verstreuter Listen. Jede Zahl lässt sich bis zum Beleg zurückverfolgen.',
    steps: [
      {
        kicker: 'Rechnungen',
        title: 'Rechnung schreiben, mit Live-PDF daneben',
        text: 'Der Editor zeigt das fertige Dokument, während du tippst. Vor dem Festschreiben prüft BillJack die Pflichtangaben.',
        points: [
          'Hinweis auf die Kleinunternehmerregelung automatisch',
          'Sperre gegen versehentlichen Umsatzsteuer-Ausweis',
          'Versand per E-Mail aus deinem eigenen Postfach',
        ],
        link: { text: 'Alles über Rechnungen', href: '/funktionen/rechnungen' },
        screen: {
          name: 'invoice-editor',
          alt: 'Rechnungseditor mit Live-PDF-Vorschau',
          kind: 'editor',
        },
      },
      {
        kicker: 'Belege',
        title: 'Beleg hochladen – die KI füllt das Formular',
        text: 'PDF oder Handyfoto hochladen. Eine E-Rechnung – hochgeladen oder aus dem Posteingang – wird direkt gelesen, bei Fotos und PDFs schlägt die KI Lieferant, Datum, Betrag und Kategorie vor.',
        points: [
          'Strukturierte E-Rechnung zuerst, dann erst KI – und nur, wenn du sie einschaltest',
          'Jeder Vorschlag mit einem Klick übernehmen oder verwerfen',
          'Dubletten-Warnung bei gleicher Datei oder Belegnummer',
        ],
        link: { text: 'Belege und KI-Erkennung', href: '/funktionen/ki-belegerkennung' },
        screen: {
          name: 'receipt-ai',
          alt: 'Beleg-Editor mit KI-Vorschlag neben der Belegvorschau',
          kind: 'split',
        },
      },
      {
        kicker: 'Bank',
        title: 'Kontoauszug importieren und zuordnen',
        text: 'CSV oder CAMT.053 hochladen, Vorschau prüfen, übernehmen. Überlappende Exporte erzeugen keine Duplikate. Danach ordnest du Zahlungen Rechnungen und Belegen zu.',
        points: [
          'Rechnungsnummer im Verwendungszweck wird tolerant erkannt',
          'Eine Zahlung für mehrere Rechnungen – und umgekehrt',
          'Regeln aus einer Zuordnung mit einem Klick speichern',
        ],
        link: { text: 'Bank-Import und Zuordnung', href: '/funktionen/bank-import-zuordnung' },
        screen: {
          name: 'allocation',
          alt: 'Zuordnungs-Arbeitsplatz mit Vorschlägen und Begründung',
          kind: 'list',
        },
      },
      {
        kicker: 'EÜR',
        title: 'EÜR nach amtlichen Zeilen, mit ELSTER-Hilfe',
        text: 'Die Einnahmenüberschussrechnung entsteht aus deinen Zuordnungen. Per Klick siehst du, welche Buchungen hinter einer Zeile stehen.',
        points: [
          'Werte in Formular-Reihenfolge mit Kopier-Knöpfen',
          'Jahresabschluss-Check vor dem Abschließen',
          'Jahreswechsel-Regel für wiederkehrende Zahlungen',
        ],
        link: { text: 'EÜR und Jahresabschluss', href: '/funktionen/euer-jahresabschluss' },
        screen: {
          name: 'euer',
          alt: 'EÜR mit aufgeklappten Zeilen und Drilldown bis zum Beleg',
          kind: 'report',
        },
      },
    ],
  },
  grid: {
    title: 'Alles, was deine Buchhaltung braucht',
    intro:
      'Gebaut für Selbständige mit Einnahmenüberschussrechnung – vom ersten Angebot bis zum Jahresabschluss.',
    items: [
      {
        icon: 'invoice',
        title: 'Rechnungen',
        text: 'Editor mit Live-PDF, Pflichtangaben-Prüfung, unveränderlich nach dem Festschreiben.',
        href: '/funktionen/rechnungen',
      },
      {
        icon: 'repeat',
        title: 'Wiederkehrende Rechnungen',
        text: 'Abos mit Leistungszeitraum, vier Automatik-Stufen und Lauf-Historie.',
        href: '/funktionen/wiederkehrende-rechnungen',
      },
      {
        icon: 'undo',
        title: 'Storno und Korrektur',
        text: 'Storno mit einem Klick, Teilkorrektur mit Grund, eigener Nummernkreis.',
        href: '/funktionen/storno-korrektur',
      },
      {
        icon: 'quote',
        title: 'Angebote und Mahnwesen',
        text: 'Angebot wird Rechnungsentwurf, Zahlungserinnerung, Mahnstufen.',
        href: '/funktionen/angebote-mahnwesen',
      },
      {
        icon: 'code',
        title: 'E-Rechnung',
        text: 'XRechnung und ZUGFeRD beim Hochladen und aus dem Posteingang einlesen, XRechnung auf Wunsch ausstellen.',
        href: '/funktionen/e-rechnung',
      },
      {
        icon: 'receipt',
        title: 'Belege',
        text: 'Upload, Aufteilung auf Kategorien, Eigenbeleg, § 13b-Kennzeichen.',
        href: '/funktionen/belege',
      },
      {
        icon: 'bank',
        title: 'Bank-Import',
        text: 'CSV- und CAMT.053-Import mit Vorschau, ohne Duplikate, mit Kontostand-Abgleich.',
        href: '/funktionen/bank-import-zuordnung',
      },
      {
        icon: 'match',
        title: 'Zuordnung',
        text: 'Vorschläge mit Punktzahl und Begründung, Regeln, Sammelbestätigung.',
        href: '/funktionen/bank-import-zuordnung',
      },
      {
        icon: 'chart',
        title: 'EÜR',
        text: 'Amtliche Zeilen, Drilldown bis zum Beleg, ELSTER-Übertragungshilfe.',
        href: '/funktionen/euer-jahresabschluss',
      },
      {
        icon: 'box',
        title: 'Anlagen',
        text: 'GWG-Erkennung, lineare Abschreibung, Verzeichnis für die EÜR.',
        href: '/funktionen/anlagen',
      },
      {
        icon: 'mail',
        title: 'E-Mail-Versand',
        text: 'Aus deinem Postfach per SMTP, Vorlagen, Versandprotokoll.',
        href: '/funktionen/e-mail-versand',
      },
      {
        icon: 'sparkle',
        title: 'KI-Belegerkennung',
        text: 'Belege auslesen, Kategorien vorschlagen – abschaltbar, eigener Schlüssel.',
        href: '/funktionen/ki-belegerkennung',
      },
      {
        icon: 'plug',
        title: 'API und MCP',
        text: 'API-Token mit Rechten, MCP-Server für KI-Assistenten, Webhooks.',
        href: '/funktionen/api-mcp',
      },
      {
        icon: 'shield',
        title: 'Sicherheit und GoBD',
        text: 'Zwei-Faktor-Pflicht, Protokoll mit Hash-Kette, Aufbewahrungsfristen.',
        href: '/funktionen/sicherheit-gobd',
      },
    ],
    more: { text: 'Alle Funktionen im Überblick', href: '/funktionen/' },
  },
  quickstart: {
    title: 'In wenigen Befehlen starten',
    intro:
      'Du brauchst einen Server mit Docker und eine Domain. Ein Compose-Paket startet alles: Web, API, Hintergrunddienst, Datenbank, TLS-Zertifikat und Backup. Das erste Bauen der Images dauert einige Minuten.',
    commands: quickstartCommands,
    note: 'Danach legst du das erste Konto an und richtest die Zwei-Faktor-Anmeldung ein.',
    copy: 'Kopieren',
    copied: 'Kopiert',
    link: { text: 'Zur Installationsanleitung', href: '/doku/installation' },
  },
  fit: {
    title: 'Passt BillJack zu dir?',
    yesTitle: 'Passt gut, wenn du …',
    yes: [
      'selbständig bist und deinen Gewinn per Einnahmenüberschussrechnung ermittelst',
      'die Kleinunternehmerregelung nach § 19 UStG nutzt',
      'deine Daten selbst in der Hand behalten willst',
      'mit Docker umgehen kannst – oder jemanden kennst, der das kann',
    ],
    noTitle: 'Passt (noch) nicht, wenn du …',
    no: [
      'Umsatzsteuer ausweist und Voranmeldungen abgibst – die Regelbesteuerung ist vorbereitet, aber noch nicht aktiv',
      'bilanzieren oder doppelt buchen musst',
      'Lohnabrechnung oder Lagerverwaltung brauchst',
      'eine fertig betriebene Cloud-Lösung mit Anbieter-Support suchst',
    ],
  },
  security: {
    title: 'Sicherheit ist Architektur, kein Zusatz',
    intro:
      'BillJack hält Rechnungen, Bankbewegungen und Postfach-Zugangsdaten. Deshalb gelten die Schutzregeln für jede Zeile Code – und sie halten auch dann, wenn jeder den Quelltext kennt.',
    items: [
      {
        icon: 'key',
        title: 'Zwei-Faktor-Pflicht',
        text: 'Passwort plus Authenticator-App für jedes Konto, Wiederherstellungscodes, Sitzungen einzeln beenden.',
      },
      {
        icon: 'lock',
        title: 'Geheimnisse verschlüsselt',
        text: 'Postfach-Passwörter und KI-Schlüssel liegen verschlüsselt in der Datenbank; ein Datenbank-Abzug allein genügt nicht.',
      },
      {
        icon: 'history',
        title: 'Lückenloses Protokoll',
        text: 'Jede Aktion steht im Verlauf. Eine Hash-Kette macht nachträgliche Änderungen erkennbar.',
      },
      {
        icon: 'users',
        title: 'Rollen und Arbeitsbereiche',
        text: 'Inhaber, Mitarbeit, Lesen – getrennt je Arbeitsbereich, zusätzlich abgesichert in der Datenbank.',
      },
      {
        icon: 'download',
        title: 'Backup und Export',
        text: 'Verschlüsselte Backups mit Wiederherstellungstest, Gesamtexport in offenen Formaten.',
      },
      {
        icon: 'eyeOff',
        title: 'Keine Telemetrie',
        text: 'BillJack meldet nichts nach Hause. Externe Dienste nur, wenn du sie ausdrücklich einschaltest.',
      },
    ],
    link: { text: 'Sicherheit und GoBD im Detail', href: '/funktionen/sicherheit-gobd' },
  },
  ai: {
    title: 'KI und MCP – mit Leine',
    intro:
      'Künstliche Intelligenz hilft beim Lesen und Vorschlagen. Entscheiden und festschreiben tust du.',
    points: [
      {
        title: 'Belege auslesen',
        text: 'Lieferant, Belegnummer, Datum, Betrag, Positionen und Kategorie als Vorschlag.',
      },
      {
        title: 'Eigener Schlüssel, eigene Wahl',
        text: 'Den Schlüssel deines KI-Anbieters hinterlegst du in den Einstellungen – verschlüsselt, nie wieder angezeigt.',
      },
      {
        title: 'MCP-Server eingebaut',
        text: 'Verbinde einen KI-Assistenten über das Model Context Protocol. Jedes Werkzeug läuft durch dieselben Prüfungen und Rechte wie die Oberfläche.',
      },
      {
        title: 'Festschreiben nur mit Freigabe',
        text: 'Ein API-Token darf standardmäßig nur lesen. Entwürfe, Festschreiben und Senden sind einzeln freizugeben.',
      },
    ],
    chat: {
      user: 'Leg einen Rechnungsentwurf für die Musterfirma GmbH an: 8 Stunden Webdesign à 85 €.',
      tool: 'billjack · Rechnungsentwurf anlegen',
      result:
        'Entwurf angelegt: Musterfirma GmbH, 1 Position, 680,00 €. Noch nicht festgeschrieben.',
      note: 'Beispiel mit erfundenen Daten',
    },
    links: [
      { text: 'KI-Belegerkennung', href: '/funktionen/ki-belegerkennung' },
      { text: 'API und MCP', href: '/funktionen/api-mcp' },
      { text: 'MCP verbinden', href: '/doku/mcp-verbinden' },
    ],
  },
  compare: {
    title: 'Selbst gehostet oder Cloud-Abo?',
    intro: 'Beides hat seine Berechtigung. Diese Kriterien helfen bei der Entscheidung.',
    link: { text: 'Ausführlicher Vergleich', href: '/alternative-zu-cloud-buchhaltung' },
  },
  open: {
    title: 'Frei, offen und gemeinsam besser',
    text: 'BillJack ist Open Source unter der AGPL-3.0. Du kannst den Code lesen, prüfen, anpassen und selbst betreiben. Wenn dir das Projekt gefällt, gib ihm einen Stern auf GitHub – so finden es andere Selbständige leichter.',
    star: 'Stern auf GitHub vergeben',
    contribute: { text: 'Mitmachen', href: '/doku/entwicklung' },
    license: 'Lizenz: GNU Affero General Public License v3.0',
  },
};

const quickstartCommandsEn = `git clone https://github.com/__REPO__.git billjack && cd billjack
cp infra/.env.production.example infra/.env     # set your domain and sender
sh infra/scripts/generate-secrets.sh              # generate strong keys
docker compose -f infra/compose.production.yml build
docker compose -f infra/compose.production.yml up -d`;

export const homeEn: HomeContent = {
  hero: {
    eyebrow: 'Open source · self-hosted · built for German small businesses',
    title: 'Bookkeeping for freelancers –',
    titleAccent: 'on your own server.',
    lead: 'Write invoices, capture receipts, match bank transactions and prepare your EÜR: BillJack keeps your bookkeeping in one place, with no subscription and without your numbers ever touching someone else’s servers.',
    primary: { text: 'Install now', link: '/en/doku/installation' },
    secondary: 'View on GitHub',
    facts: ['AGPL-3.0', 'Docker Compose', 'AI optional', 'MCP server'],
    screenAlt:
      'BillJack dashboard with profit, open invoices and the small-business threshold monitor',
  },
  benefits: {
    title: 'Less bookkeeping, more certainty',
    intro:
      'BillJack is made for the short, recurring tasks – and for every number being right at the end of the year.',
    items: [
      {
        icon: 'match',
        title: 'Match in seconds',
        text: 'One workspace for payments and receipts: suggestions with reasons, fully keyboard-driven, confident matches confirmed in one click.',
      },
      {
        icon: 'lock',
        title: 'Finalised means final',
        text: 'Invoices are checked before they are finalised, get a gap-free number and cannot be changed afterwards. Corrections go through a cancellation.',
      },
      {
        icon: 'server',
        title: 'Your data, your server',
        text: 'You run BillJack yourself – at home, on a rented server or in your company network. Full export at any time, in open formats.',
      },
      {
        icon: 'sparkle',
        title: 'AI if you want it',
        text: 'Let AI read your receipts – with your own key, switched on separately, always as a suggestion. Switched off, nothing leaves the system.',
      },
    ],
  },
  flow: {
    title: 'From receipt to EÜR',
    intro:
      'One continuous flow instead of scattered lists. Every number can be traced back to its receipt.',
    steps: [
      {
        kicker: 'Invoices',
        title: 'Write an invoice with a live PDF next to it',
        text: 'The editor shows the finished document while you type. Before finalising, BillJack checks the mandatory details.',
        points: [
          'Small-business (§ 19 UStG) note added automatically',
          'Guard against stating VAT by mistake',
          'Sent by e-mail from your own mailbox',
        ],
        link: { text: 'All about invoices', href: '/en/funktionen/rechnungen' },
        screen: {
          name: 'invoice-editor',
          alt: 'Invoice editor with live PDF preview',
          kind: 'editor',
        },
      },
      {
        kicker: 'Receipts',
        title: 'Upload a receipt – AI fills in the form',
        text: 'Upload a PDF or a phone photo. An e-invoice – uploaded or from the mail inbox – is read directly; for photos and PDFs AI suggests supplier, date, amount and category.',
        points: [
          'Structured e-invoice first, then AI – and only if you switch it on',
          'Accept or dismiss every suggestion in one click',
          'Duplicate warning for the same file or receipt number',
        ],
        link: { text: 'Receipts and AI recognition', href: '/en/funktionen/ki-belegerkennung' },
        screen: {
          name: 'receipt-ai',
          alt: 'Receipt editor with an AI suggestion next to the receipt preview',
          kind: 'split',
        },
      },
      {
        kicker: 'Bank',
        title: 'Import your statement and match it',
        text: 'Upload a CSV or CAMT.053 file, check the preview, import. Overlapping exports never create duplicates. Then match payments to invoices and receipts.',
        points: [
          'Invoice numbers in the reference are recognised tolerantly',
          'One payment for several invoices – and vice versa',
          'Save a rule from a match in one click',
        ],
        link: { text: 'Bank import and matching', href: '/en/funktionen/bank-import-zuordnung' },
        screen: {
          name: 'allocation',
          alt: 'Matching workspace with suggestions and reasons',
          kind: 'list',
        },
      },
      {
        kicker: 'EÜR',
        title: 'EÜR by official form lines, with an ELSTER helper',
        text: 'The cash-basis profit statement (EÜR) is built from your matches. One click shows the entries behind any line.',
        points: [
          'Values in form order with copy buttons',
          'Year-end check before closing the year',
          'Year-change rule for recurring payments',
        ],
        link: { text: 'EÜR and year-end', href: '/en/funktionen/euer-jahresabschluss' },
        screen: {
          name: 'euer',
          alt: 'EÜR with expanded lines and drill-down to the receipt',
          kind: 'report',
        },
      },
    ],
  },
  grid: {
    title: 'Everything your bookkeeping needs',
    intro:
      'Built for freelancers using the German cash-basis method (EÜR) – from the first quote to the year-end.',
    items: [
      {
        icon: 'invoice',
        title: 'Invoices',
        text: 'Editor with live PDF, mandatory-detail check, immutable once finalised.',
        href: '/en/funktionen/rechnungen',
      },
      {
        icon: 'repeat',
        title: 'Recurring invoices',
        text: 'Subscriptions with service periods, four automation levels and run history.',
        href: '/en/funktionen/wiederkehrende-rechnungen',
      },
      {
        icon: 'undo',
        title: 'Cancellation and correction',
        text: 'One-click cancellation, partial correction with a reason, own number range.',
        href: '/en/funktionen/storno-korrektur',
      },
      {
        icon: 'quote',
        title: 'Quotes and dunning',
        text: 'Quote becomes invoice draft, payment reminder, dunning levels.',
        href: '/en/funktionen/angebote-mahnwesen',
      },
      {
        icon: 'code',
        title: 'E-invoicing',
        text: 'Read XRechnung and ZUGFeRD on upload and from the mail inbox, issue XRechnung on request.',
        href: '/en/funktionen/e-rechnung',
      },
      {
        icon: 'receipt',
        title: 'Receipts',
        text: 'Upload, split across categories, self-issued receipts, reverse-charge flag.',
        href: '/en/funktionen/belege',
      },
      {
        icon: 'bank',
        title: 'Bank import',
        text: 'CSV and CAMT.053 import with preview, no duplicates, balance check.',
        href: '/en/funktionen/bank-import-zuordnung',
      },
      {
        icon: 'match',
        title: 'Matching',
        text: 'Suggestions with score and reason, rules, bulk confirmation.',
        href: '/en/funktionen/bank-import-zuordnung',
      },
      {
        icon: 'chart',
        title: 'EÜR',
        text: 'Official form lines, drill-down to the receipt, ELSTER helper.',
        href: '/en/funktionen/euer-jahresabschluss',
      },
      {
        icon: 'box',
        title: 'Fixed assets',
        text: 'Low-value asset detection, straight-line depreciation, register for the EÜR.',
        href: '/en/funktionen/anlagen',
      },
      {
        icon: 'mail',
        title: 'Sending by e-mail',
        text: 'From your mailbox via SMTP, templates, delivery log.',
        href: '/en/funktionen/e-mail-versand',
      },
      {
        icon: 'sparkle',
        title: 'AI receipt recognition',
        text: 'Read receipts, suggest categories – switchable, your own key.',
        href: '/en/funktionen/ki-belegerkennung',
      },
      {
        icon: 'plug',
        title: 'API and MCP',
        text: 'API tokens with scopes, MCP server for AI assistants, webhooks.',
        href: '/en/funktionen/api-mcp',
      },
      {
        icon: 'shield',
        title: 'Security and GoBD',
        text: 'Mandatory two-factor sign-in, hash-chained audit log, retention periods.',
        href: '/en/funktionen/sicherheit-gobd',
      },
    ],
    more: { text: 'All features at a glance', href: '/en/funktionen/' },
  },
  quickstart: {
    title: 'Up and running in a few commands',
    intro:
      'You need a server with Docker and a domain. One Compose setup starts everything: web, API, background worker, database, TLS certificate and backup. Building the images the first time takes a few minutes.',
    commands: quickstartCommandsEn,
    note: 'Then you create the first account and set up two-factor sign-in.',
    copy: 'Copy',
    copied: 'Copied',
    link: { text: 'Read the installation guide', href: '/en/doku/installation' },
  },
  fit: {
    title: 'Is BillJack right for you?',
    yesTitle: 'A good fit if you …',
    yes: [
      'are self-employed in Germany and determine your profit with an EÜR',
      'use the small-business scheme under § 19 UStG (no VAT)',
      'want to keep your data in your own hands',
      'are comfortable with Docker – or know someone who is',
    ],
    noTitle: 'Not (yet) a fit if you …',
    no: [
      'charge VAT and file VAT returns – standard taxation is prepared but not active yet',
      'need double-entry bookkeeping or a balance sheet',
      'need payroll or inventory management',
      'want a fully managed cloud service with vendor support',
    ],
  },
  security: {
    title: 'Security is architecture, not an add-on',
    intro:
      'BillJack holds invoices, bank transactions and mailbox credentials. That is why the security rules apply to every line of code – and they hold even though everyone can read the source.',
    items: [
      {
        icon: 'key',
        title: 'Mandatory two-factor sign-in',
        text: 'Password plus authenticator app for every account, recovery codes, end sessions one by one.',
      },
      {
        icon: 'lock',
        title: 'Encrypted secrets',
        text: 'Mailbox passwords and AI keys are stored encrypted; a database dump alone is not enough.',
      },
      {
        icon: 'history',
        title: 'Complete audit log',
        text: 'Every action is recorded. A hash chain makes later tampering detectable.',
      },
      {
        icon: 'users',
        title: 'Roles and workspaces',
        text: 'Owner, member, read-only – separated per workspace, enforced in the database as well.',
      },
      {
        icon: 'download',
        title: 'Backup and export',
        text: 'Encrypted backups with restore test, full export in open formats.',
      },
      {
        icon: 'eyeOff',
        title: 'No telemetry',
        text: 'BillJack never phones home. External services only when you explicitly switch them on.',
      },
    ],
    link: { text: 'Security and GoBD in detail', href: '/en/funktionen/sicherheit-gobd' },
  },
  ai: {
    title: 'AI and MCP – on a leash',
    intro:
      'Artificial intelligence helps with reading and suggesting. You decide and you finalise.',
    points: [
      {
        title: 'Read receipts',
        text: 'Supplier, receipt number, date, amount, line items and category as a suggestion.',
      },
      {
        title: 'Your key, your choice',
        text: 'You store your AI provider’s key in the settings – encrypted and never shown again.',
      },
      {
        title: 'Built-in MCP server',
        text: 'Connect an AI assistant via the Model Context Protocol. Every tool runs through the same checks and permissions as the web app.',
      },
      {
        title: 'Finalise only with permission',
        text: 'An API token can only read by default. Drafts, finalising and sending are granted one by one.',
      },
    ],
    chat: {
      user: 'Create an invoice draft for Musterfirma GmbH: 8 hours of web design at €85.',
      tool: 'billjack · create invoice draft',
      result: 'Draft created: Musterfirma GmbH, 1 line item, €680.00. Not finalised yet.',
      note: 'Example with invented data',
    },
    links: [
      { text: 'AI receipt recognition', href: '/en/funktionen/ki-belegerkennung' },
      { text: 'API and MCP', href: '/en/funktionen/api-mcp' },
      { text: 'Connect via MCP', href: '/en/doku/mcp-verbinden' },
    ],
  },
  compare: {
    title: 'Self-hosted or cloud subscription?',
    intro: 'Both have their place. These criteria help you decide.',
    link: { text: 'Detailed comparison', href: '/en/alternative-zu-cloud-buchhaltung' },
  },
  open: {
    title: 'Free, open and better together',
    text: 'BillJack is open source under the AGPL-3.0. You can read, audit, adapt and run the code yourself. If you like the project, give it a star on GitHub – it helps other freelancers find it.',
    star: 'Star on GitHub',
    contribute: { text: 'Contribute', href: '/en/doku/entwicklung' },
    license: 'License: GNU Affero General Public License v3.0',
  },
};
