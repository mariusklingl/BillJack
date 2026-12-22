// Einstellungen › Steuer with a stateful fake server (answers in the shape of the contract,
// everything invented): off by default and without a rate, the rate only from the user, notices
// with four amounts and their sum, history read only, readers change nothing.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { settingsSections } from '../settings/public.ts';
import { taxReserveModule } from './module.ts';
import { TaxSettingsPage } from './TaxSettingsPage.tsx';
import { failure, notice, renderWithReserve } from './tax-reserve-test-kit.tsx';

const RATE_HINT =
  'Den Satz legst du selbst fest; BillJack schlägt keinen vor und berechnet nicht deine Steuer – frag im Zweifel deine Steuerberatung.';

const writes = <Call extends { method: string }>(calls: Call[]) =>
  calls.filter((call) => call.method !== 'GET');

describe('tax-reserve module', () => {
  it('has the page /settings/tax and the entry "Steuer" in the settings navigation', () => {
    expect(taxReserveModule.routes.map((route) => route.path)).toEqual(['/settings/tax']);
    const section = settingsSections.find((entry) => entry.id === 'tax');
    expect(section?.href).toBe('/settings/tax');
    expect(section?.permission).toBeUndefined();
  });
});

describe('TaxSettingsPage', () => {
  it('R-RES-01: starts off, without a rate, with the hint at the field', async () => {
    renderWithReserve(<TaxSettingsPage />);
    expect(
      await screen.findByRole('heading', { name: 'Steuer-Rücklage und Vorauszahlungen' }),
    ).toBeInTheDocument();
    const toggle = await screen.findByRole('switch', { name: /Rücklage nach deinem Satz zeigen/ });
    expect(toggle).not.toBeChecked();
    expect(screen.getByLabelText(/^Dein Rücklage-Satz in %/)).toHaveValue('');
    expect(screen.getByText(RATE_HINT)).toBeInTheDocument();
    // R-RES-01: no rate is proposed – not even as a range from "Ratgeber".
    expect(document.body.textContent).not.toMatch(/\d+\s*[–-]\s*\d+\s*%/);
    expect(
      screen.getByText(
        'BillJack berechnet nicht deine Steuer. Es zeigt, wie viel nach deinem eigenen Satz zurückgelegt sein sollte, und erinnert an die Vorauszahlungen aus deinem Bescheid.',
      ),
    ).toBeInTheDocument();
  });

  it('R-RES-01: switching on without a rate asks for it and sends nothing', async () => {
    const { calls } = renderWithReserve(<TaxSettingsPage />);
    await userEvent.click(await screen.findByRole('switch', { name: /Rücklage nach deinem Satz/ }));
    await userEvent.click(screen.getByRole('button', { name: /^Speichern/ }));
    expect(
      await screen.findByText('Gib deinen Satz ein, um die Rücklage einzuschalten.'),
    ).toBeInTheDocument();
    expect(writes(calls)).toEqual([]);
  });

  it('refuses a rate that is no rate, without sending it', async () => {
    const { calls } = renderWithReserve(<TaxSettingsPage />);
    await userEvent.type(await screen.findByLabelText(/^Dein Rücklage-Satz in %/), '120');
    await userEvent.click(screen.getByRole('button', { name: /^Speichern/ }));
    expect(
      await screen.findByText(
        'Gib einen Satz zwischen 0 und 100 mit höchstens zwei Nachkommastellen ein.',
      ),
    ).toBeInTheDocument();
    expect(writes(calls)).toEqual([]);
  });

  it('R-RES-01: saves the user’s own rate in hundredths of a percent and lists it', async () => {
    const { calls } = renderWithReserve(<TaxSettingsPage />);
    await userEvent.click(await screen.findByRole('switch', { name: /Rücklage nach deinem Satz/ }));
    await userEvent.type(screen.getByLabelText(/^Dein Rücklage-Satz in %/), '27,5');
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByText('Gespeichert')).toBeInTheDocument();
    expect(writes(calls)).toEqual([
      expect.objectContaining({ method: 'PUT', body: { enabled: true, rateBp: 2750 } }),
    ]);
    expect(
      await screen.findByText('Ab 05.03.2027: eingeschaltet, Satz 27,5 %'),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText(/^Dein Rücklage-Satz in %/)).toHaveValue('27,5');
    });
  });

  it('switching off keeps the last rate', async () => {
    const { calls } = renderWithReserve(<TaxSettingsPage />, {
      settings: {
        enabled: true,
        rateBp: 3000,
        validFrom: '2027-01-02',
        history: [
          {
            id: '0190a000-0000-7000-8000-000000000701',
            enabled: true,
            rateBp: 3000,
            validFrom: '2027-01-02',
            createdAt: '2027-01-02T08:00:00.000Z',
          },
        ],
      },
    });
    const toggle = await screen.findByRole('switch', { name: /Rücklage nach deinem Satz/ });
    expect(toggle).toBeChecked();
    expect(screen.getByLabelText(/^Dein Rücklage-Satz in %/)).toHaveValue('30');
    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole('button', { name: /^Speichern/ }));
    await screen.findAllByText('Gespeichert');
    expect(writes(calls)[0]?.body).toEqual({ enabled: false, rateBp: 3000 });
    expect(await screen.findByText('Ab 05.03.2027: ausgeschaltet')).toBeInTheDocument();
    expect(screen.getByText('Ab 02.01.2027: eingeschaltet, Satz 30 %')).toBeInTheDocument();
  });

  it('R-FRIST-02: a new notice takes four amounts, shows their sum and is listed as applying', async () => {
    const earlier = notice({ taxYear: 2027, q1Cents: 100_000, totalCents: 1_000_000 });
    const { calls } = renderWithReserve(<TaxSettingsPage />, { notices: [earlier] });
    await userEvent.click(await screen.findByRole('button', { name: /Neuer Bescheid/ }));
    const form = screen.getByRole('form', { name: 'Neuer Bescheid über Vorauszahlungen' });
    const year = within(form).getByLabelText(/^Jahr/);
    await userEvent.clear(year);
    await userEvent.type(year, '2027');
    const amounts = ['1.200', '1.200', '1.350,50', '1.350,50'];
    for (const [index, amount] of amounts.entries()) {
      const month = ['03', '06', '09', '12'][index] ?? '';
      await userEvent.type(
        within(form).getByLabelText(
          new RegExp(`^Q${String(index + 1)} \\(fällig am 10\\.${month}\\.\\)`),
        ),
        `${amount}\t`,
      );
    }
    await userEvent.tab();
    await waitFor(() => {
      expect(within(form).getByText(/^Summe:/).textContent).toBe('Summe: 5.101,00\u00a0€');
    });
    await userEvent.click(within(form).getByRole('button', { name: /Bescheid speichern/ }));
    expect(await screen.findByText('Bescheid gespeichert')).toBeInTheDocument();
    expect(writes(calls)).toEqual([
      expect.objectContaining({
        method: 'POST',
        body: {
          taxYear: 2027,
          q1Cents: 120_000,
          q2Cents: 120_000,
          q3Cents: 135_050,
          q4Cents: 135_050,
          noticeDate: null,
        },
      }),
    ]);
    const table = await screen.findByRole('table', { name: 'Erfasste Bescheide' });
    await waitFor(() => {
      expect(
        within(table)
          .getAllByText(/^(gilt|ersetzt)$/)
          .map((cell) => cell.textContent),
      ).toEqual(['gilt', 'ersetzt']);
    });
    expect(within(table).getByText('5.101,00 €')).toBeInTheDocument();
  });

  it('R-FRIST-02: a notice needs a year and all four amounts (0 is allowed)', async () => {
    const { calls } = renderWithReserve(<TaxSettingsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Neuer Bescheid/ }));
    const form = screen.getByRole('form', { name: 'Neuer Bescheid über Vorauszahlungen' });
    const year = within(form).getByLabelText(/^Jahr/);
    await userEvent.clear(year);
    await userEvent.type(year, '1999');
    await userEvent.type(within(form).getByLabelText(/^Q1 /), '0\t');
    await userEvent.click(within(form).getByRole('button', { name: /Bescheid speichern/ }));
    expect(within(form).getByText('Gib ein Jahr zwischen 2020 und 2100 ein.')).toBeInTheDocument();
    expect(within(form).getAllByText('Gib einen Betrag ein (0 ist erlaubt).')).toHaveLength(3);
    expect(writes(calls)).toEqual([]);
  });

  it('without notices shows the empty state with what a notice brings', async () => {
    renderWithReserve(<TaxSettingsPage />);
    expect(await screen.findByText('Noch kein Bescheid erfasst')).toBeInTheDocument();
    expect(
      screen.getByText(/Termine sind der 10\.03\., 10\.06\., 10\.09\. und 10\.12\./),
    ).toBeInTheDocument();
  });

  it('the role "Lesen" reads everything and can change nothing', async () => {
    renderWithReserve(<TaxSettingsPage />, { role: 'readonly', notices: [notice()] });
    expect(
      await screen.findByText('Nur Eigentümer und Verwalter können das ändern.'),
    ).toBeInTheDocument();
    expect(await screen.findByRole('switch', { name: /Rücklage nach deinem Satz/ })).toBeDisabled();
    expect(screen.getByLabelText(/^Dein Rücklage-Satz in %/)).toBeDisabled();
    expect(screen.queryByRole('button', { name: /^Speichern/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Neuer Bescheid/ })).not.toBeInTheDocument();
    expect(await screen.findByRole('table', { name: 'Erfasste Bescheide' })).toBeInTheDocument();
  });

  it('shows an error with a retry that asks again', async () => {
    let attempts = 0;
    const { calls } = renderWithReserve(<TaxSettingsPage />, {
      overrides: {
        'GET /settings': () => {
          attempts += 1;
          return attempts === 1
            ? failure(500)
            : new Response(
                JSON.stringify({ enabled: false, rateBp: null, validFrom: null, history: [] }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
              );
        },
      },
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Erneut versuchen' }));
    expect(
      await screen.findByRole('switch', { name: /Rücklage nach deinem Satz/ }),
    ).toBeInTheDocument();
    expect(calls.filter((call) => call.url.endsWith('/tax-reserve/settings'))).toHaveLength(2);
  });
});
