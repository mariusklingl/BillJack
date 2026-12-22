import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  apiFailure,
  backend,
  callsTo,
  euerReport,
  json,
  renderReports,
  snapshot,
  yearEndCheck,
} from './reports-test-kit.tsx';

const TAX_ADVICE = /du solltest|wir empfehlen|empfehlung|steuerlich sinnvoll|spar(e|st) steuern/i;

describe('EuerPage (SCR-50)', () => {
  it('shows the blocks with their lines, the profit and always Entnahmen and Einlagen', async () => {
    await renderReports('/reports/euer?year=2026');
    expect(await screen.findByRole('heading', { level: 1, name: 'EÜR 2026' })).toBeInTheDocument();
    const income = await screen.findByRole('table', { name: 'Betriebseinnahmen' });
    // Line 12 and the sum of the income.
    expect(within(income).getAllByText('1.820,00 €')).toHaveLength(2);
    const expense = screen.getByRole('table', { name: 'Betriebsausgaben' });
    expect(within(expense).getByText('318,45 €')).toBeInTheDocument();
    // R-EUR-10: hospitality 70 % on the line, the rest named.
    expect(within(expense).getByText('70,00 €')).toBeInTheDocument();
    expect(within(expense).getByText('davon nicht abziehbar 30,00 €')).toBeInTheDocument();
    const privateTable = screen.getByRole('table', { name: 'Entnahmen und Einlagen' });
    expect(within(privateTable).getByText('Entnahmen')).toBeInTheDocument();
    expect(within(privateTable).getByText('Einlagen')).toBeInTheDocument();
    // R-EUR-02: the schema 2026 is not compared yet.
    expect(
      screen.getByText('Zeilennummern vor der Abgabe mit dem amtlichen Vordruck vergleichen'),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(TAX_ADVICE);
  });

  it('R-GOBD-02: the bridge leads from the allocated payments to the profit', async () => {
    const report = euerReport();
    await renderReports('/reports/euer?year=2026');
    const start = await screen.findByText('Zugeordnete Zahlungen (Saldo)');
    const bridge = start.closest('dl');
    if (!bridge) throw new Error('no list');
    expect(bridge).toHaveAttribute('aria-label', 'Vom Geldfluss zum Gewinn');
    expect(within(bridge).getByText('= Gewinn oder Verlust')).toBeInTheDocument();
    const r = report.reconciliation;
    const profit =
      r.cashFlowCents +
      r.nonCashIncomeCents -
      r.nonCashExpenseCents +
      r.withdrawalFlowCents -
      r.depositFlowCents -
      r.neutralCents -
      r.privateUseCents -
      r.unassignedCents;
    // R-EUR-10: the 30 € of hospitality that are not deductible were paid but stay in the profit.
    expect(profit + 30_00).toBe(report.totals.profitCents);
    expect(
      within(bridge).getByText('+ nicht abziehbare Teile (Bewirtung, Geschenke)'),
    ).toBeInTheDocument();
    expect(bridge.textContent).toContain(
      new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2 }).format(
        report.totals.profitCents / 100,
      ),
    );
  });

  it('a loss carries the minus sign and the word', async () => {
    const report = euerReport();
    const lines = report.lines.map((line) =>
      line.positionKey === 'euer.sum.gewinn' ? { ...line, valueCents: -250_00 } : line,
    );
    await renderReports(
      '/reports/euer?year=2026',
      backend({
        report: () =>
          json({ ...report, lines, totals: { ...report.totals, profitCents: -250_00 } }),
      }),
    );
    const result = await screen.findByRole('table', { name: 'Gewinnermittlung' });
    expect(result.textContent).toContain('−250,00');
    expect(within(result).getByText('Verlust')).toBeInTheDocument();
  });

  it('asks the server for the quarter', async () => {
    const user = userEvent.setup();
    const { network } = await renderReports('/reports/euer?year=2026');
    await screen.findByRole('table', { name: 'Betriebseinnahmen' });
    await user.click(screen.getByRole('radio', { name: 'Quartal' }));
    await waitFor(() => {
      expect(
        callsTo(network, 'GET', /^\/api\/v1\/reports\/euer$/).some(
          (call) => new URL(call.url).searchParams.get('quarter') === '1',
        ),
      ).toBe(true);
    });
  });

  it('opens the bookings of a line; their sum is the line', async () => {
    const user = userEvent.setup();
    const { network } = await renderReports('/reports/euer?year=2026');
    const expense = await screen.findByRole('table', { name: 'Betriebsausgaben' });
    await user.click(within(expense).getByText('318,45 €'));
    const entries = await screen.findByRole('table', { name: 'Buchungen dieser Zeile' });
    expect(within(entries).getByText('Papierhaus Nord GmbH')).toBeInTheDocument();
    expect(within(entries).getByRole('link', { name: 'R-118' })).toBeInTheDocument();
    expect(within(entries).getAllByText('318,45 €').length).toBe(2);
    expect(
      callsTo(network, 'GET', /^\/api\/v1\/reports\/euer\/entries$/).some(
        (call) => new URL(call.url).searchParams.get('lineNo') !== null,
      ),
    ).toBe(true);
  });

  it('a closed year says so; an error offers a retry', async () => {
    await renderReports(
      '/reports/euer?year=2026',
      backend({
        report: () =>
          json(euerReport({ source: 'snapshot', lock: { lockedAt: '2027-03-05T09:30:00.000Z' } })),
      }),
    );
    expect(await screen.findByText('Abgeschlossen am 05.03.2027')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Korrekturen buchst du in einem offenen Jahr/);
  });

  it('shows an error state', async () => {
    await renderReports(
      '/reports/euer?year=2026',
      backend({ report: () => apiFailure(500, 'INTERNAL') }),
    );
    expect(await screen.findByText('Die EÜR konnte nicht geladen werden.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeInTheDocument();
  });
});

describe('ElsterPage (SCR-51)', () => {
  it('lists the values as ELSTER takes them and counts the ticked rows', async () => {
    const user = userEvent.setup();
    await renderReports('/reports/elster?year=2026');
    expect(await screen.findByText('Öffne in ELSTER die Anlage EÜR 2026.')).toBeInTheDocument();
    expect(screen.getByText('Selbständige Arbeit')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Zeilen zum Übertragen' });
    expect(within(table).getByText('1820,00')).toBeInTheDocument();
    expect(within(table).queryByText(/€/u)).not.toBeInTheDocument();
    const rows = euerReport().elster.length;
    expect(screen.getByText(`0 von ${String(rows)} Zeilen übertragen`)).toBeInTheDocument();
    const first = euerReport().elster[0];
    await user.click(
      within(table).getByRole('checkbox', {
        name: `Zeile ${String(first?.lineNo)} übertragen`,
      }),
    );
    expect(screen.getByText(`1 von ${String(rows)} Zeilen übertragen`)).toBeInTheDocument();
    expect(screen.getByText('Kontrollsummen')).toBeInTheDocument();
  });
});

describe('YearEndPage (SCR-52)', () => {
  it('lists the check with its status, the deadline and the figures', async () => {
    await renderReports('/reports/year-end?year=2026');
    const list = await screen.findByRole('list', { name: 'Prüfliste' });
    expect(within(list).getByText('Alle Bankbewegungen zugeordnet')).toBeInTheDocument();
    expect(within(list).getAllByText('Erledigt').length).toBe(8);
    expect(within(list).getByText('Hinweis')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Abgabefrist ohne Steuerberatung 02.08.2027 (der 31.07. fällt auf ein Wochenende oder einen Feiertag)',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Was beim Abschluss passiert')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(TAX_ADVICE);
  });

  it('R-EUR-06: before 11.01. the window of the ten-day rule is open and names the day closing works', async () => {
    await renderReports(
      '/reports/year-end?year=2026',
      backend({
        check: yearEndCheck({
          closable: false,
          items: [
            ...yearEndCheck().items,
            {
              code: 'ten_day_window_open',
              severity: 'blocker',
              done: false,
              count: 1,
              appliedCount: 0,
            },
          ],
        }),
      }),
    );
    expect(await screen.findByText('Zeitraum der 10-Tage-Regel vorbei')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Bis zum 10.01.2027 können wiederkehrende Zahlungen noch zu diesem Jahr gehören (10-Tage-Regel). Abschließen lässt sich das Jahr ab dem 11.01.2027.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Jahr 2026 abschließen' })).toBeDisabled();
  });

  it('R-EUR-01/R-EUR-07: what closing does says a later error belongs to its own year, not the new one', async () => {
    await renderReports('/reports/year-end?year=2026');
    await screen.findByText('Was beim Abschluss passiert');
    expect(document.body.textContent).not.toMatch(/Korrekturen buchst du im neuen Jahr/);
    expect(document.body.textContent).toMatch(/betrifft er die EÜR dieses Jahres/);
  });

  it('closes the year only after the year is typed in', async () => {
    const user = userEvent.setup();
    const { network } = await renderReports('/reports/year-end?year=2026');
    const button = await screen.findByRole('button', { name: 'Jahr 2026 abschließen' });
    await waitFor(() => {
      expect(button).toBeEnabled();
    });
    await user.click(button);
    const dialog = await screen.findByRole('alertdialog', { name: '2026 abschließen?' });
    await user.click(within(dialog).getByRole('button', { name: 'Abschließen' }));
    expect(await within(dialog).findByText('Tippe genau 2026.')).toBeInTheDocument();
    expect(callsTo(network, 'POST', /close$/)).toHaveLength(0);
    await user.type(within(dialog).getByRole('textbox'), '2026');
    await user.click(within(dialog).getByRole('button', { name: 'Abschließen' }));
    await waitFor(() => {
      expect(callsTo(network, 'POST', /close$/).map((call) => call.body)).toEqual([
        { confirmYear: 2026 },
      ]);
    });
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
  });

  it('shows the blockers the server names', async () => {
    const user = userEvent.setup();
    await renderReports(
      '/reports/year-end?year=2026',
      backend({
        close: () =>
          apiFailure(409, 'REPORT_YEAR_NOT_CLOSABLE', { blockers: ['unallocated_transactions'] }),
      }),
    );
    const button = await screen.findByRole('button', { name: 'Jahr 2026 abschließen' });
    await waitFor(() => {
      expect(button).toBeEnabled();
    });
    await user.click(button);
    const dialog = await screen.findByRole('alertdialog');
    await user.type(within(dialog).getByRole('textbox'), '2026');
    await user.click(within(dialog).getByRole('button', { name: 'Abschließen' }));
    expect(
      await within(dialog).findByText('Das Jahr lässt sich noch nicht abschließen:'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Alle Bankbewegungen zugeordnet')).toBeInTheDocument();
  });

  it('with blockers or without `manage` the button stays off', async () => {
    await renderReports(
      '/reports/year-end?year=2026',
      backend({
        check: yearEndCheck({
          closable: false,
          items: yearEndCheck().items.map((item) =>
            item.code === 'drafts' ? { ...item, done: false, count: 2 } : item,
          ),
        }),
      }),
    );
    expect(await screen.findByText('2 Entwürfe sind auf dieses Jahr datiert.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Jahr 2026 abschließen' })).toBeDisabled();
  });

  it('a member cannot close', async () => {
    await renderReports('/reports/year-end?year=2026', backend({ role: 'member' }));
    expect(await screen.findByRole('button', { name: 'Jahr 2026 abschließen' })).toBeDisabled();
    expect(
      screen.getByText(
        'Nur die Inhaberin oder der Inhaber des Arbeitsbereichs schließt ein Jahr ab.',
      ),
    ).toBeInTheDocument();
  });

  it('a closed year shows its stored EÜR', async () => {
    await renderReports(
      '/reports/year-end?year=2026',
      backend({
        check: yearEndCheck({
          closable: false,
          lock: { lockedAt: snapshot.generatedAt },
          snapshot: { id: snapshot.id, generatedAt: snapshot.generatedAt },
        }),
      }),
    );
    expect(await screen.findByText('2026 ist abgeschlossen')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Gespeicherte EÜR (PDF)' })).toHaveAttribute(
      'href',
      '/api/v1/reports/snapshots/2026/pdf',
    );
    expect(screen.queryByRole('button', { name: 'Jahr 2026 abschließen' })).not.toBeInTheDocument();
  });
});
