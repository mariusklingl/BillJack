import type { WorkItem } from '@billjack/contracts';
import { describe, expect, it } from 'vitest';
import { buildDigestMail, DIGEST_FOOTER, type DigestMailInput } from './mail.ts';

const PUBLIC_URL = 'https://billjack.example/';

const item = (key: string, extra: Partial<WorkItem> = {}): WorkItem => ({
  key,
  kind: 'invoice_overdue',
  severity: 'warning',
  title: `Rechnung RE-${key} ist überfällig`,
  detail: 'Holzwerk GmbH · 1.234,56 € offen',
  href: `/invoices/${key}`,
  ...extra,
});

const input = (items: WorkItem[], extra: Partial<DigestMailInput> = {}): DigestMailInput => ({
  items,
  withAmounts: false,
  cadence: 'weekly',
  today: '2027-06-07',
  publicUrl: PUBLIC_URL,
  ...extra,
});

const SECRETS = ['Holzwerk', '1.234,56', 'RE-2046', 'RE-2047', 'Kundin Mustermann', 'DE89'];

describe('buildDigestMail without amounts', () => {
  const items = [
    item('2046', { dueDate: '2027-05-20', title: 'Rechnung RE-2046 ist überfällig – Holzwerk' }),
    item('2047', { dueDate: '2027-06-01', title: 'Rechnung RE-2047 ist überfällig' }),
    item('2048', {
      dueDate: '2027-06-03',
      severity: 'urgent',
      title: 'Rechnung RE-2048 – Kundin Mustermann',
    }),
    {
      key: 'allocation.transactions',
      kind: 'transactions_unallocated',
      severity: 'info',
      title: '5 Zahlungen sind noch keinem Beleg zugeordnet',
      detail: 'DE89 3704 0044 0532 0130 00 – Älteste vom 01.03.2027',
      href: '/allocation',
      count: 5,
    } satisfies WorkItem,
  ];

  it('names counts and deadlines only – no title, name, number, amount or IBAN of an entry', () => {
    const mail = buildDigestMail(input(items));
    for (const secret of SECRETS) {
      expect(mail.text, secret).not.toContain(secret);
      expect(mail.html, secret).not.toContain(secret);
      expect(mail.subject, secret).not.toContain(secret);
    }
    expect(mail.text).toContain('2 überfällige Rechnungen – fällig seit 20.05.2027');
    expect(mail.text).toContain('1 überfällige Rechnung – fällig seit 03.06.2027');
    expect(mail.text).toContain('5 Zahlungen ohne Beleg');
  });

  it('subject is neutral and counts the open items (entries with a count count as many)', () => {
    expect(buildDigestMail(input(items)).subject).toBe('BillJack: 8 offene Punkte');
    expect(buildDigestMail(input([item('1')])).subject).toBe('BillJack: 1 offener Punkt');
    expect(buildDigestMail(input([])).subject).toBe('BillJack: nichts zu erledigen');
  });

  it('groups by urgency, most urgent first', () => {
    const { text } = buildDigestMail(input(items));
    expect(text.indexOf('Dringend')).toBeGreaterThan(-1);
    expect(text.indexOf('Dringend')).toBeLessThan(text.indexOf('Wichtig'));
    expect(text.indexOf('Wichtig')).toBeLessThan(text.indexOf('Zur Kenntnis'));
  });

  it('says "fällig am" for a deadline that has not passed', () => {
    const { text } = buildDigestMail(
      input([
        {
          key: 'reports.year_end:2026',
          kind: 'year_end_open',
          severity: 'warning',
          title: 'Der Jahresabschluss 2026 steht noch aus',
          href: '/reports/year-end',
          dueDate: '2027-07-31',
        },
      ]),
    );
    expect(text).toContain('Der Jahresabschluss steht noch aus – fällig am 31.07.2027');
  });

  it('links to the page of a group when all entries share it, else to the worklist – no token', () => {
    const { text } = buildDigestMail(input(items));
    expect(text).toContain('https://billjack.example/allocation');
    expect(text).toContain('https://billjack.example/work');
    expect(text).not.toMatch(/token|[?&]t=/i);
    expect(text).not.toContain('billjack.example//');
  });

  it('knows offers, dunning and tax prepayments by their kind – still without their titles', () => {
    const { text } = buildDigestMail(
      input([
        item('o', {
          kind: 'offer_expiring',
          title: 'Angebot AN-0007 läuft bald ab',
          severity: 'info',
        }),
        item('d', { kind: 'dunning_due', title: 'Geheimer Titel', severity: 'warning', count: 3 }),
        item('t', {
          kind: 'tax_prepayment_due',
          title: 'Vorauszahlung 1.250,00 €',
          severity: 'info',
        }),
        item('i', { kind: 'inbox_review', title: 'Geheimer Titel', severity: 'info', count: 2 }),
      ]),
    );
    expect(text).toContain('1 ablaufendes Angebot');
    expect(text).toContain('2 Eingänge warten auf Prüfung');
    expect(text).toContain('3 Rechnungen bereit zur Mahnung');
    expect(text).toContain('1 Einkommensteuer-Vorauszahlung');
    expect(text).not.toContain('weiterer offener Punkt');
    expect(text).not.toMatch(/AN-0007|Geheimer Titel|1\.250,00/);
  });

  it('R-KU-07: knows the passed turnover limit by its kind – without the amounts', () => {
    const { text } = buildDigestMail(
      input([
        item('u', {
          kind: 'turnover_limit_exceeded',
          title: 'Vereinnahmt 2027: 100.000,01 €',
          severity: 'urgent',
        }),
      ]),
    );
    expect(text).toContain('Die Umsatzgrenze ist überschritten – Steuerstatus prüfen');
    expect(text).not.toContain('weiterer offener Punkt');
    expect(text).not.toMatch(/100\.000,01/);
  });

  it('R-BANK-07: knows the statement coverage by its kinds – without account names and days', () => {
    const { text } = buildDigestMail(
      input([
        item('g', {
          kind: 'bank_coverage_gap',
          title: 'Konto „Geheimkonto“: Auszug 01.02.–19.02.2027 fehlt möglicherweise',
          severity: 'warning',
        }),
        item('g2', { kind: 'bank_coverage_gap', title: 'Geheimer Titel', severity: 'warning' }),
        item('s', {
          kind: 'bank_coverage_stale',
          title: 'Konto „Geheimkonto“: Letzter Import vor 23 Tagen',
          severity: 'info',
        }),
        item('n', { kind: 'bank_coverage_none', title: 'Geheimer Titel', severity: 'info' }),
        item('b', {
          kind: 'bank_balance_deviation',
          title: 'Konto „Geheimkonto“: Saldo laut Bank weicht ab',
          severity: 'warning',
        }),
      ]),
    );
    expect(text).toContain('2 Lücken in den Kontoauszügen');
    expect(text).toContain('1 Konto mit altem Kontoauszug');
    expect(text).toContain('1 Konto ohne Kontoauszug');
    expect(text).toContain('1 Konto mit abweichendem Saldo');
    expect(text).not.toContain('weiterer offener Punkt');
    expect(text).not.toMatch(/Geheim|01\.02\.|23 Tagen/);
  });

  it('folds an unknown kind into "weitere offene Punkte"', () => {
    const { text } = buildDigestMail(
      input([item('x', { kind: 'brand_new_kind', title: 'Geheimer Titel', severity: 'info' })]),
    );
    expect(text).toContain('1 weiterer offener Punkt');
    expect(text).not.toContain('Geheimer Titel');
  });

  it('counts every kind of recurring invoice attention as one group', () => {
    const { text } = buildDigestMail(
      input([
        item('a', { kind: 'recurring_run_failed', severity: 'urgent', href: '/recurring/a' }),
        item('b', { kind: 'recurring_caught_up', severity: 'urgent', href: '/recurring/b' }),
      ]),
    );
    expect(text).toContain('2 Abo-Rechnungen brauchen dich');
  });
});

describe('buildDigestMail with amounts', () => {
  it('names the titles as the worklist shows them', () => {
    const mail = buildDigestMail(
      input([item('2046', { title: 'Rechnung RE-2046 ist überfällig' })], { withAmounts: true }),
    );
    expect(mail.text).toContain('Rechnung RE-2046 ist überfällig');
    expect(mail.text).toContain('https://billjack.example/invoices/2046');
    expect(mail.html).toContain('href="https://billjack.example/invoices/2046"');
    expect(mail.subject).toBe('BillJack: 1 offener Punkt');
  });

  it('keeps the subject neutral even with titles', () => {
    const mail = buildDigestMail(
      input([item('2046', { title: 'Rechnung RE-2046 – Holzwerk' })], { withAmounts: true }),
    );
    expect(mail.subject).not.toContain('Holzwerk');
    expect(mail.subject).not.toContain('RE-2046');
  });
});

describe('buildDigestMail: limit, escaping, empty, footer, probe', () => {
  it('names at most 20 entries and counts the rest as "und N weitere"', () => {
    const many = Array.from({ length: 27 }, (_, i) =>
      item(String(1000 + i), { title: `Eintrag ${String(1000 + i)}` }),
    );
    const mail = buildDigestMail(input(many, { withAmounts: true }));
    expect(mail.text.match(/^• /gm)).toHaveLength(20);
    expect(mail.text).toContain('… und 7 weitere');
    expect(mail.html).toContain('… und 7 weitere');
    expect(mail.subject).toBe('BillJack: 27 offene Punkte');
  });

  it('escapes everything it inserts into the HTML part and keeps a title on one line', () => {
    const mail = buildDigestMail(
      input([item('1', { title: 'A <script>alert("x")</script> & "B"\nzweite Zeile' })], {
        withAmounts: true,
      }),
    );
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &quot;B&quot; zweite Zeile',
    );
    expect(mail.text).toContain('• A <script>alert("x")</script> & "B" zweite Zeile');
  });

  it('has no image, no remote content and no tracking pixel', () => {
    const { html } = buildDigestMail(input([item('1')]));
    expect(html).not.toMatch(/<img|<link|<script|<iframe|url\(|src=/i);
    expect(
      html
        .match(/https?:\/\/[^"'<\s]+/g)
        ?.every((url) => url.startsWith('https://billjack.example')),
    ).toBe(true);
  });

  it('says so when nothing is open, and offers no link to the worklist then', () => {
    const mail = buildDigestMail(input([], { cadence: 'monthly' }));
    expect(mail.points).toBe(0);
    expect(mail.text).toContain('in diesem Monat ist nichts offen.');
    expect(mail.text).not.toContain('Alle offenen Punkte');
  });

  it('ends with the footer of the brief, in text and HTML', () => {
    const mail = buildDigestMail(input([item('1')]));
    expect(DIGEST_FOOTER).toBe(
      'Du bekommst diese Mail, weil du den Wochenbrief eingeschaltet hast – abschalten unter Profil › Benachrichtigungen.',
    );
    expect(mail.text.trimEnd().endsWith(DIGEST_FOOTER)).toBe(true);
    expect(mail.html).toContain(DIGEST_FOOTER);
  });

  it('marks a probe mail in its first lines', () => {
    const mail = buildDigestMail(input([item('1')], { probe: true }));
    expect(mail.text).toContain('Das ist eine Probe-Mail');
    expect(buildDigestMail(input([item('1')])).text).not.toContain('Probe-Mail');
  });
});
