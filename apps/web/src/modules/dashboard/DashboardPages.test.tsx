import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  auditEntry,
  backend,
  callsTo,
  dashboard,
  failure,
  json,
  renderDashboard,
  workItems,
} from './dashboard-test-kit.tsx';

const TAX_ADVICE = /du solltest|wir empfehlen|empfehlung|steuerlich sinnvoll|spar(e|st) steuern/i;

describe('DashboardPage (SCR-10)', () => {
  it('DSH-02: shows income, expenses and profit of the year and the month, named after the EÜR', async () => {
    await renderDashboard('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Übersicht' })).toBeInTheDocument();
    const year = await screen.findByRole('group', { name: 'Jahr 2027' });
    expect(within(year).getByText('4.200,00 €')).toBeInTheDocument();
    expect(within(year).getByText('1.150,50 €')).toBeInTheDocument();
    expect(within(year).getByText('3.049,50 €')).toBeInTheDocument();
    expect(within(year).getByText('Wie in der EÜR 2027')).toBeInTheDocument();
    const month = screen.getByRole('group', { name: 'März 2027' });
    expect(within(month).getByText('1.200,00 €')).toBeInTheDocument();
    expect(within(month).getByText('900,00 €')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(TAX_ADVICE);
  });

  it('a loss is named as a loss', async () => {
    await renderDashboard(
      '/',
      backend({
        overview: () =>
          json(
            dashboard({
              yearFigures: { incomeCents: 100_00, expenseCents: 350_00, profitCents: -250_00 },
            }),
          ),
      }),
    );
    const year = await screen.findByRole('group', { name: 'Jahr 2027' });
    expect(within(year).getByText('Verlust')).toBeInTheDocument();
  });

  it('DSH-02: the month chart has a table with the twelve months and the running month marked', async () => {
    await renderDashboard('/');
    await screen.findByRole('figure', { name: 'Monatsverlauf' });
    expect(screen.getByRole('columnheader', { name: 'Mär (lfd.)' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Dez' })).toBeInTheDocument();
    expect(screen.getAllByText('1.500,00').length).toBeGreaterThan(0);
  });

  it('DSH-03: open and overdue invoices lead to the filtered list', async () => {
    await renderDashboard('/');
    const open = await screen.findByRole('link', { name: /Offen/ });
    expect(open).toHaveAttribute('href', '/invoices?tab=open');
    expect(within(open).getByText('2.380,00 €')).toBeInTheDocument();
    const overdue = screen.getByRole('link', { name: /Überfällig/ });
    expect(overdue).toHaveAttribute('href', '/invoices?tab=overdue');
    expect(within(overdue).getByText('595,00 €')).toBeInTheDocument();
    expect(within(overdue).getByText('1 Rechnung')).toBeInTheDocument();
  });

  it('DSH-06: names what is missing and links to the places that fix it', async () => {
    await renderDashboard('/');
    expect(await screen.findByRole('link', { name: '4 Zahlungen ohne Beleg' })).toHaveAttribute(
      'href',
      '/allocation',
    );
    expect(
      screen.getByRole('link', { name: /2 Belege ohne Zahlung \(149,70\s€ offen\)/ }),
    ).toHaveAttribute('href', '/allocation/lists');
  });

  it('DSH-06: nothing missing says so', async () => {
    await renderDashboard(
      '/',
      backend({
        overview: () =>
          json(
            dashboard({
              completeness: {
                transactionsWithoutDocument: 0,
                receiptsWithoutPayment: 0,
                receiptsOpenCents: 0,
              },
            }),
          ),
      }),
    );
    expect(
      await screen.findByText('Alle Zahlungen und Belege sind zugeordnet.'),
    ).toBeInTheDocument();
  });

  it('DSH-05 and DSH-07: balances, last payments and the next recurring invoices', async () => {
    await renderDashboard('/');
    const accounts = await screen.findByRole('list', { name: 'Konten' });
    expect(within(accounts).getByText('Geschäftskonto')).toBeInTheDocument();
    expect(within(accounts).getByText('5.320,00 €')).toBeInTheDocument();
    const recent = screen.getByRole('list', { name: 'Letzte Zahlungen' });
    expect(within(recent).getByText(/Holzwerk Nord GmbH/)).toBeInTheDocument();
    const upcoming = screen.getByRole('list', { name: 'Bald fällige Abo-Rechnungen' });
    expect(within(upcoming).getByText(/Tischlerei Holzwerk GmbH/)).toBeInTheDocument();
    expect(within(upcoming).getByText('59,50 €')).toBeInTheDocument();
  });

  it('R-KU-04: shows the guard with symbol and word, the percentage and the projection', async () => {
    await renderDashboard('/');
    expect(
      await screen.findByRole('heading', { name: 'Kleinunternehmergrenze 2027' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Über 80 % der Grenze · 84 % der Grenze von 25.000,00 €/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Unter der Grenze · 21 % der Grenze von 100.000,00 €/),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Hochgerechnet auf das Jahr: 84.000,00 €/)).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(TAX_ADVICE);
  });

  it('R-KU-04: without the small-business rules there is no guard block', async () => {
    await renderDashboard('/', backend({ overview: () => json(dashboard({ guard: null })) }));
    await screen.findByRole('group', { name: 'Jahr 2027' });
    expect(
      screen.queryByRole('heading', { name: /Kleinunternehmergrenze/ }),
    ).not.toBeInTheDocument();
  });

  it('PLT-05: the most urgent entries of the worklist stand on top, with the way to them', async () => {
    await renderDashboard('/');
    const list = await screen.findByRole('list', { name: 'Zu erledigen' });
    const entries = within(list).getAllByRole('listitem');
    expect(entries).toHaveLength(3);
    expect(entries[0]).toHaveTextContent('Rechnung RE-2027-001 ist seit 41 Tagen überfällig');
    expect(within(entries[0]!).getByText('Dringend')).toBeInTheDocument();
    expect(within(entries[0]!).getByRole('link', { name: /Öffnen/ })).toHaveAttribute(
      'href',
      '/invoices/01939c4e-0000-7000-8000-0000000000f1',
    );
  });

  it('PLT-05: a failing worklist does not take the overview down', async () => {
    await renderDashboard('/', backend({ work: () => failure(500) }));
    expect(await screen.findByRole('group', { name: 'Jahr 2027' })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Zu erledigen' })).not.toBeInTheDocument();
  });

  it('DSH-01: the quick actions are links', async () => {
    await renderDashboard('/');
    const actions = await screen.findByRole('group', { name: 'Schnellaktionen' });
    expect(within(actions).getByRole('link', { name: /Neue Rechnung/ })).toHaveAttribute(
      'href',
      '/invoices/new',
    );
  });

  it('shows an error with a retry that asks again', async () => {
    const user = userEvent.setup();
    let fail = true;
    const network = backend({ overview: () => (fail ? failure(500) : json(dashboard())) });
    await renderDashboard('/', network);
    expect(
      await screen.findByText('Die Übersicht konnte nicht geladen werden'),
    ).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByRole('group', { name: 'Jahr 2027' })).toBeInTheDocument();
  });

  it('9.4: shows the card "Rücklage" of the tax reserve when it is switched on', async () => {
    await renderDashboard(
      '/',
      backend({
        reserve: () =>
          json({
            enabled: true,
            year: 2027,
            today: '2027-03-05',
            rateBp: 3000,
            profitCents: 3_049_50,
            targetCents: 914_85,
            paidCents: 0,
            openCents: 914_85,
            overpaidCents: 0,
            categoryId: '01939c4e-0000-7000-8000-0000000000f9',
            bankBalance: { totalCents: 5_320_00, accountCount: 1, lastImportAt: null },
            reverseCharge: { period: '2027-Q1', taxCents: 0 },
            prepayments: null,
          }),
      }),
    );
    const card = await screen.findByRole('region', { name: 'Rücklage' });
    expect(within(card).getAllByText('914,85 €')).toHaveLength(2);
    expect(
      within(card).getByText('Keine Steuerberatung – der Satz kommt von dir.'),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(TAX_ADVICE);
  });

  it('9.4: without the tax reserve there is no card and nothing waits for it', async () => {
    const { network } = await renderDashboard('/');
    await screen.findByRole('group', { name: 'Jahr 2027' });
    await waitFor(() => {
      expect(callsTo(network, /^\/api\/v1\/tax-reserve$/)).toHaveLength(1);
    });
    expect(screen.queryByRole('region', { name: 'Rücklage' })).not.toBeInTheDocument();
  });

  it('only reads: no call but GET', async () => {
    const { network } = await renderDashboard('/');
    await screen.findByRole('group', { name: 'Jahr 2027' });
    expect(network.calls.every((call) => call.method === 'GET')).toBe(true);
  });
});

describe('WorkPage (SCR-04)', () => {
  it('names the list once: the page heading, no second heading with the same words', async () => {
    await renderDashboard('/work');
    await screen.findByRole('list', { name: 'Zu erledigen' });
    expect(screen.getAllByRole('heading', { name: 'Zu erledigen' })).toHaveLength(1);
  });

  it('PLT-05: lists every entry with severity word, detail and due date', async () => {
    await renderDashboard('/work');
    const list = await screen.findByRole('list', { name: 'Zu erledigen' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(within(list).getByText('595,00 € offen')).toBeInTheDocument();
    expect(within(list).getByText('fällig 23.01.2027')).toBeInTheDocument();
    expect(within(list).getByText('Dringend')).toBeInTheDocument();
    expect(within(list).getByText('Bald')).toBeInTheDocument();
    expect(within(list).getByText('Zur Info')).toBeInTheDocument();
  });

  it('PLT-05: an aggregated entry names its count once, in the title', async () => {
    await renderDashboard('/work');
    const list = await screen.findByRole('list', { name: 'Zu erledigen' });
    expect(within(list).queryByText(/^\d+×/)).not.toBeInTheDocument();
    expect(within(list).getAllByText(/^4 /)).toHaveLength(1);
  });

  it('PLT-05: a source that could not be read is an entry, the others stay', async () => {
    await renderDashboard(
      '/work',
      backend({
        work: () =>
          json({
            items: [
              ...workItems.slice(0, 1),
              {
                key: 'dashboard.source_failed:delivery.failed',
                kind: 'source_failed',
                severity: 'warning',
                title: 'Einträge aus „E-Mail-Versand“ konnten nicht geladen werden',
                href: '/work',
              },
            ],
          }),
      }),
    );
    const list = await screen.findByRole('list', { name: 'Zu erledigen' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(
      within(list).getByText('Einträge aus „E-Mail-Versand“ konnten nicht geladen werden'),
    ).toBeInTheDocument();
  });

  it('says so when there is nothing to do', async () => {
    await renderDashboard('/work', backend({ work: () => json({ items: [] }) }));
    expect(await screen.findByText('Nichts zu erledigen')).toBeInTheDocument();
  });

  it('shows an error with a retry', async () => {
    await renderDashboard('/work', backend({ work: () => failure(500) }));
    expect(await screen.findByText('Die Liste konnte nicht geladen werden')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeInTheDocument();
  });
});

describe('HistoryPage (PLT-06)', () => {
  it('lists who did what, newest as the server gives it', async () => {
    await renderDashboard('/history');
    const table = await screen.findByRole('table', { name: 'Verlauf' });
    expect(within(table).getAllByText('Rechnung RE-2027-002 festgeschrieben')).toHaveLength(2);
    expect(within(table).getAllByText('Jana Petersen')).toHaveLength(2);
    expect(within(table).getAllByText('04.03.2027 08:14')).toHaveLength(2);
  });

  it('names a token as the actor', async () => {
    await renderDashboard(
      '/history',
      backend({
        audit: () =>
          json({
            items: [auditEntry(1, { actor: { kind: 'api_token', name: 'Buchhaltungs-Agent' } })],
          }),
      }),
    );
    expect(await screen.findByText('Buchhaltungs-Agent · API-Zugang')).toBeInTheDocument();
  });

  it('asks the server for the chosen kind', async () => {
    const user = userEvent.setup();
    const { network } = await renderDashboard('/history');
    await screen.findByRole('table', { name: 'Verlauf' });
    await user.click(screen.getByRole('combobox', { name: 'Art' }));
    await user.click(await screen.findByRole('option', { name: 'Beleg' }));
    await waitFor(() => {
      expect(
        callsTo(network, /^\/api\/v1\/audit$/).some(
          (call) => new URL(call.url).searchParams.get('entityType') === 'receipt',
        ),
      ).toBe(true);
    });
  });

  it('loads the next page on "Mehr laden"', async () => {
    const user = userEvent.setup();
    const { network } = await renderDashboard(
      '/history',
      backend({
        audit: (call) =>
          new URL(call.url).searchParams.get('cursor')
            ? json({ items: [auditEntry(3, { summary: 'Beleg angelegt' })] })
            : json({ items: [auditEntry(1), auditEntry(2)], nextCursor: 'c2' }),
      }),
    );
    await user.click(await screen.findByRole('button', { name: 'Mehr laden' }));
    expect(await screen.findByText('Beleg angelegt')).toBeInTheDocument();
    expect(callsTo(network, /^\/api\/v1\/audit$/)).toHaveLength(2);
  });

  it('says so when there are no entries', async () => {
    await renderDashboard('/history', backend({ audit: () => json({ items: [] }) }));
    expect(await screen.findByText('Noch keine Einträge')).toBeInTheDocument();
  });

  it('shows an error with a retry', async () => {
    await renderDashboard('/history', backend({ audit: () => failure(500) }));
    expect(await screen.findByText('Der Verlauf konnte nicht geladen werden')).toBeInTheDocument();
  });

  it('an owner has the chain of the log checked and reads that it is intact', async () => {
    const user = userEvent.setup();
    const { network } = await renderDashboard(
      '/history',
      backend({ role: 'owner', verify: () => json({ ok: true, entries: 1284 }) }),
    );
    await user.click(await screen.findByRole('button', { name: 'Protokoll prüfen' }));
    expect(
      await screen.findByText(
        'Das Protokoll ist unverändert: 1284 Einträge geprüft, die Kette ist lückenlos.',
      ),
    ).toBeInTheDocument();
    expect(callsTo(network, /^\/api\/v1\/audit\/verify$/)).toHaveLength(1);
  });

  it('a broken chain is an alert that names the entry and stays', async () => {
    const user = userEvent.setup();
    await renderDashboard(
      '/history',
      backend({ role: 'owner', verify: () => json({ ok: false, entries: 40, brokenAtSeq: 17 }) }),
    );
    await user.click(await screen.findByRole('button', { name: 'Protokoll prüfen' }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Das Protokoll wurde verändert')).toBeInTheDocument();
    expect(
      within(alert).getByText(/Ab Eintrag 17 stimmen die Prüfsummen nicht mehr/),
    ).toBeInTheDocument();
    expect(within(alert).queryByRole('button')).not.toBeInTheDocument();
  });

  it('members and read-only members see the log but cannot start the check', async () => {
    for (const role of ['member', 'readonly'] as const) {
      const { network } = await renderDashboard('/history', backend({ role }));
      await screen.findByRole('table', { name: 'Verlauf' });
      // The role is known (the session was read) and the button still is not there.
      await waitFor(() => {
        expect(callsTo(network, /^\/api\/v1\/session$/).length).toBeGreaterThan(0);
      });
      expect(screen.queryByRole('button', { name: 'Protokoll prüfen' })).not.toBeInTheDocument();
      cleanup();
    }
  });
});
