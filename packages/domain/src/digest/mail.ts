// The text and HTML of the brief into one's own mailbox: fixed templates, German, informal
// address, no images, no tracking, no remote content. Every value that is inserted is escaped
// (HTML) or reduced to one line (text). Without amounts the mail names counts and deadlines only
// – never a title of the worklist, so no name, number, amount or purpose of a payment gets in.
import type { DigestCadence, WorkItem, WorkItemSeverity } from '@billjack/contracts';
import { MAX_DIGEST_ENTRIES } from '@billjack/contracts';
import { germanDate } from '../invoice/dates.ts';

export interface DigestMailInput {
  /** The worklist of the person, already filtered by their rights and sorted. */
  readonly items: readonly WorkItem[];
  /** `true`: the titles of the worklist; `false`: counts and deadlines only. */
  readonly withAmounts: boolean;
  readonly cadence: DigestCadence;
  /** Business day in the workspace – decides "fällig am" or "fällig seit". */
  readonly today: string;
  /** `PUBLIC_URL` of the instance; every link is this plus a relative path, never a token. */
  readonly publicUrl: string;
  /** A probe mail says so in its first line. */
  readonly probe?: boolean;
}

export interface DigestMail {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  /** How many open items the mail names (counts of the entries added up). */
  readonly points: number;
}

interface Line {
  readonly severity: WorkItemSeverity;
  readonly text: string;
  readonly url: string;
  readonly points: number;
}

const SEVERITIES: readonly WorkItemSeverity[] = ['urgent', 'warning', 'info'];
const HEADINGS: Record<WorkItemSeverity, string> = {
  urgent: 'Dringend',
  warning: 'Wichtig',
  info: 'Zur Kenntnis',
};

export const DIGEST_FOOTER =
  'Du bekommst diese Mail, weil du den Wochenbrief eingeschaltet hast – abschalten unter Profil › Benachrichtigungen.';

const plural = (n: number, one: string, many: string): string =>
  `${String(n)} ${n === 1 ? one : many}`;

interface Neutral {
  /** Entries of these kinds are counted together. */
  readonly group: string;
  readonly label: (n: number) => string;
}

const ABO: Neutral = {
  group: 'recurring',
  label: (n) => plural(n, 'Abo-Rechnung braucht dich', 'Abo-Rechnungen brauchen dich'),
};

/** What the mail says about a kind of entry without naming anything of it. */
const NEUTRAL: Readonly<Record<string, Neutral>> = {
  invoice_overdue: {
    group: 'invoice_overdue',
    label: (n) => plural(n, 'überfällige Rechnung', 'überfällige Rechnungen'),
  },
  invoice_overdue_more: {
    group: 'invoice_overdue',
    label: (n) => plural(n, 'überfällige Rechnung', 'überfällige Rechnungen'),
  },
  invoice_drafts: {
    group: 'invoice_drafts',
    label: (n) => plural(n, 'Rechnungsentwurf wartet', 'Rechnungsentwürfe warten'),
  },
  transactions_unallocated: {
    group: 'transactions_unallocated',
    label: (n) => plural(n, 'Zahlung ohne Beleg', 'Zahlungen ohne Beleg'),
  },
  transactions_ignored_income: {
    group: 'transactions_ignored_income',
    label: (n) => plural(n, 'ignorierter Geldeingang', 'ignorierte Geldeingänge'),
  },
  receipts_unpaid: {
    group: 'receipts_unpaid',
    label: (n) => plural(n, 'unbezahlter Beleg', 'unbezahlte Belege'),
  },
  mail_failed: {
    group: 'mail_failed',
    label: (n) => plural(n, 'nicht zugestellte Rechnung', 'nicht zugestellte Rechnungen'),
  },
  year_end_open: { group: 'year_end_open', label: () => 'Der Jahresabschluss steht noch aus' },
  euer_filing_due: {
    group: 'euer_filing_due',
    label: () => 'Die Anlage EÜR ist noch abzugeben',
  },
  year_end_coming: {
    group: 'year_end_coming',
    label: () => 'Der Jahresabschluss steht bevor',
  },
  offer_expiring: {
    group: 'offer_expiring',
    label: (n) => plural(n, 'ablaufendes Angebot', 'ablaufende Angebote'),
  },
  offer_expiring_more: {
    group: 'offer_expiring',
    label: (n) => plural(n, 'ablaufendes Angebot', 'ablaufende Angebote'),
  },
  dunning_due: {
    group: 'dunning_due',
    label: (n) => plural(n, 'Rechnung bereit zur Mahnung', 'Rechnungen bereit zur Mahnung'),
  },
  turnover_limit_exceeded: {
    group: 'turnover_limit_exceeded',
    label: () => 'Die Umsatzgrenze ist überschritten – Steuerstatus prüfen',
  },
  tax_prepayment_due: {
    group: 'tax_prepayment_due',
    label: (n) => plural(n, 'Einkommensteuer-Vorauszahlung', 'Einkommensteuer-Vorauszahlungen'),
  },
  bank_coverage_gap: {
    group: 'bank_coverage_gap',
    label: (n) => plural(n, 'Lücke in den Kontoauszügen', 'Lücken in den Kontoauszügen'),
  },
  bank_coverage_stale: {
    group: 'bank_coverage_stale',
    label: (n) => plural(n, 'Konto mit altem Kontoauszug', 'Konten mit altem Kontoauszug'),
  },
  bank_coverage_none: {
    group: 'bank_coverage_none',
    label: (n) => plural(n, 'Konto ohne Kontoauszug', 'Konten ohne Kontoauszug'),
  },
  bank_balance_deviation: {
    group: 'bank_balance_deviation',
    label: (n) => plural(n, 'Konto mit abweichendem Saldo', 'Konten mit abweichendem Saldo'),
  },
  inbox_review: {
    group: 'inbox_review',
    label: (n) => plural(n, 'Eingang wartet auf Prüfung', 'Eingänge warten auf Prüfung'),
  },
  inbox_bank_check: {
    group: 'inbox_bank_check',
    label: (n) =>
      plural(
        n,
        'Rechnung im Eingang nennt eine andere Bankverbindung als bisher',
        'Rechnungen im Eingang nennen eine andere Bankverbindung als bisher',
      ),
  },
  inbox_fetch_failed: {
    group: 'inbox_fetch_failed',
    label: () => 'Der Posteingang konnte nicht abgerufen werden',
  },
  digest_failed: {
    group: 'digest_failed',
    label: () => 'Der Wochenbrief konnte nicht gesendet werden',
  },
  source_failed: {
    group: 'source_failed',
    label: () => 'Ein Bereich der Arbeitsliste konnte nicht geladen werden',
  },
};

const OTHER: Neutral = {
  group: 'other',
  label: (n) => plural(n, 'weiterer offener Punkt', 'weitere offene Punkte'),
};

function neutralOf(kind: string): Neutral {
  return NEUTRAL[kind] ?? (kind.startsWith('recurring_') ? ABO : OTHER);
}

/** One line, without control characters – a title can come from anywhere. */
function oneLine(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const pointsOf = (item: WorkItem): number => item.count ?? 1;

function deadlineText(earliest: string | undefined, today: string): string {
  if (earliest === undefined) return '';
  return earliest >= today
    ? ` – fällig am ${germanDate(earliest)}`
    : ` – fällig seit ${germanDate(earliest)}`;
}

/** Lines that name titles (with amounts): one per entry, in the order of the worklist. */
function titledLines(input: DigestMailInput, base: string): Line[] {
  return input.items.map((item) => ({
    severity: item.severity,
    text: oneLine(item.title),
    url: `${base}${item.href}`,
    points: pointsOf(item),
  }));
}

/** Lines that name counts and deadlines only: one per severity and kind of entry. */
function countedLines(input: DigestMailInput, base: string): Line[] {
  const groups = new Map<
    string,
    { severity: WorkItemSeverity; neutral: Neutral; items: WorkItem[] }
  >();
  for (const item of input.items) {
    const neutral = neutralOf(item.kind);
    const key = `${item.severity}:${neutral.group}`;
    const group = groups.get(key) ?? { severity: item.severity, neutral, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()].map((group) => {
    const points = group.items.reduce((sum, item) => sum + pointsOf(item), 0);
    const earliest = group.items
      .map((item) => item.dueDate)
      .filter((date): date is string => date !== undefined)
      .sort()[0];
    const hrefs = new Set(group.items.map((item) => item.href));
    const [only] = [...hrefs];
    return {
      severity: group.severity,
      text: `${group.neutral.label(points)}${deadlineText(earliest, input.today)}`,
      url: `${base}${hrefs.size === 1 && only !== undefined ? only : '/work'}`,
      points,
    };
  });
}

function subjectOf(points: number): string {
  if (points === 0) return 'BillJack: nichts zu erledigen';
  return `BillJack: ${points === 1 ? '1 offener Punkt' : `${String(points)} offene Punkte`}`;
}

/** The mail of one person: subject, text and HTML part, and how many items it names. */
export function buildDigestMail(input: DigestMailInput): DigestMail {
  const base = input.publicUrl.replace(/\/+$/, '');
  const points = input.items.reduce((sum, item) => sum + pointsOf(item), 0);
  const all = input.withAmounts ? titledLines(input, base) : countedLines(input, base);
  const ordered = SEVERITIES.flatMap((severity) =>
    all.filter((line) => line.severity === severity),
  );
  const shown = ordered.slice(0, MAX_DIGEST_ENTRIES);
  const hidden = ordered.slice(MAX_DIGEST_ENTRIES).reduce((sum, line) => sum + line.points, 0);
  const more = hidden === 0 ? null : `… und ${String(hidden)} weitere`;

  const intro =
    points === 0
      ? input.cadence === 'weekly'
        ? 'in dieser Woche ist nichts offen.'
        : 'in diesem Monat ist nichts offen.'
      : input.cadence === 'weekly'
        ? 'das steht diese Woche bei dir an:'
        : 'das steht diesen Monat bei dir an:';
  const probe =
    input.probe === true ? 'Das ist eine Probe-Mail – so sieht dein Brief jetzt aus.' : null;
  const workUrl = `${base}/work`;

  const textParts: string[] = ['Hallo,', ''];
  if (probe) textParts.push(probe, '');
  textParts.push(intro);
  for (const severity of SEVERITIES) {
    const lines = shown.filter((line) => line.severity === severity);
    if (lines.length === 0) continue;
    textParts.push('', HEADINGS[severity]);
    for (const line of lines) textParts.push(`• ${line.text}`, `  ${line.url}`);
  }
  if (more) textParts.push('', more);
  if (points > 0) textParts.push('', `Alle offenen Punkte: ${workUrl}`);
  textParts.push('', '-- ', 'BillJack', DIGEST_FOOTER);

  const htmlParts: string[] = [
    '<!doctype html>',
    '<html lang="de"><head><meta charset="utf-8"><title>BillJack</title></head>',
    '<body style="font-family: sans-serif; line-height: 1.5; max-width: 40rem; margin: 0 auto; padding: 1rem;">',
    '<p>Hallo,</p>',
  ];
  if (probe) htmlParts.push(`<p><em>${escapeHtml(probe)}</em></p>`);
  htmlParts.push(`<p>${escapeHtml(intro)}</p>`);
  for (const severity of SEVERITIES) {
    const lines = shown.filter((line) => line.severity === severity);
    if (lines.length === 0) continue;
    htmlParts.push(
      `<h2 style="font-size: 1rem; margin: 1.25rem 0 0.25rem;">${HEADINGS[severity]}</h2><ul>`,
    );
    for (const line of lines) {
      htmlParts.push(`<li><a href="${escapeHtml(line.url)}">${escapeHtml(line.text)}</a></li>`);
    }
    htmlParts.push('</ul>');
  }
  if (more) htmlParts.push(`<p>${escapeHtml(more)}</p>`);
  if (points > 0) {
    htmlParts.push(`<p><a href="${escapeHtml(workUrl)}">Alle offenen Punkte</a></p>`);
  }
  htmlParts.push(
    '<hr>',
    `<p style="font-size: 0.85rem; color: #555555;">BillJack<br>${escapeHtml(DIGEST_FOOTER)}</p>`,
    '</body></html>',
  );

  return {
    subject: subjectOf(points),
    text: textParts.join('\n'),
    html: htmlParts.join('\n'),
    points,
  };
}
