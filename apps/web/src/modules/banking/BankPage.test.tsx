import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  backend,
  business,
  cash,
  ID,
  json,
  listCalls,
  privateAccount,
  renderBank,
  rentDetail,
} from './bank-test-kit.tsx';

describe('BankPage', () => {
  it('shows the movements with balance, state and the summary under the list', async () => {
    await renderBank('/bank');
    const table = await screen.findByRole('table', { name: 'Bewegungen' });
    expect(within(table).getByText('Muster Vermietung')).toBeInTheDocument();
    expect(within(table).getByText('Miete März')).toBeInTheDocument();
    expect(within(table).getByText('Kaffeerösterei Nordlicht')).toBeInTheDocument();
    // The sign carries the direction, a foreign amount shows next to the booked one.
    expect(within(table).getByText(/−850,00/)).toBeInTheDocument();
    expect(within(table).getByText(/USD/)).toBeInTheDocument();
    expect(within(table).getByText('2 Bewegungen · 1 offen')).toBeInTheDocument();
    // The built-in "Privat bezahlt" has no movements and no tab.
    const accountTabs = screen.getByRole('tablist', { name: 'Konten' });
    expect(within(accountTabs).getByRole('tab', { name: 'Geschäftskonto' })).toBeInTheDocument();
    expect(within(accountTabs).getByRole('tab', { name: 'Barkasse' })).toBeInTheDocument();
    expect(within(accountTabs).queryByRole('tab', { name: privateAccount.name })).toBeNull();
    expect(screen.getByText(/Stand: letzter Import am 04\.03\.2027/)).toBeInTheDocument();
  });

  it('shows the first-run state when there is no bank account yet', async () => {
    await renderBank(
      '/bank',
      backend({
        accounts: [{ ...cash, transactionCount: 0, openCount: 0 }, privateAccount],
        transactions: [],
      }),
    );
    expect(await screen.findByRole('heading', { name: 'Noch kein Bankkonto' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Bankkonto anlegen/ }).length).toBeGreaterThan(0);
  });

  it('warns when the bank balance differs from the calculated one (R-BANK-06)', async () => {
    await renderBank(
      '/bank',
      backend({
        accounts: [
          {
            ...business,
            bankBalanceCents: 120_000,
            bankBalanceDate: '2027-03-04',
            bankBalanceDifferenceCents: -3_456,
          },
          cash,
          privateAccount,
        ],
      }),
    );
    expect(await screen.findByText('Prüfen: Saldo laut Bank weicht ab')).toBeInTheDocument();
    expect(screen.getByText(/Differenz −34,56/)).toBeInTheDocument();
  });

  it('puts account and status tab into the request and the address', async () => {
    const user = userEvent.setup();
    const { network, router } = await renderBank('/bank');
    await screen.findByRole('table', { name: 'Bewegungen' });
    await user.click(screen.getByRole('tab', { name: 'Barkasse' }));
    await waitFor(() => {
      expect(listCalls(network).at(-1)?.get('accountId')).toBe(ID.cash);
    });
    await user.click(screen.getByRole('tab', { name: /^Offen/ }));
    await waitFor(() => {
      expect(listCalls(network).at(-1)?.get('tab')).toBe('open');
    });
    expect(router.state.location.search).toMatchObject({ account: ID.cash, tab: 'open' });
  });

  it('opens a movement in a sheet and shows the raw line as plain text', async () => {
    const user = userEvent.setup();
    await renderBank('/bank');
    const table = await screen.findByRole('table', { name: 'Bewegungen' });
    await user.click(within(table).getByText('Muster Vermietung'));
    const sheet = await screen.findByRole('dialog');
    expect(await within(sheet).findByText('Zeile aus der Datei')).toBeInTheDocument();
    // A formula from the file stays text: shown, never evaluated or linked.
    const formula = rentDetail.raw?.['Partner Name'] ?? '';
    expect(within(sheet).getByText(formula)).toBeInTheDocument();
    expect(within(sheet).queryByRole('link')).toBeNull();
    expect(within(sheet).getByRole('button', { name: 'Ignorieren' })).toBeInTheDocument();
  });

  it('R-EUR-05: ignoring asks for a reason; "Sonstiges" needs a text', async () => {
    const user = userEvent.setup();
    const network = backend();
    await renderBank('/bank', network);
    const table = await screen.findByRole('table', { name: 'Bewegungen' });
    await user.click(within(table).getByText('Muster Vermietung'));
    const sheet = await screen.findByRole('dialog');
    await user.click(await within(sheet).findByRole('button', { name: 'Ignorieren' }));
    const ask = await screen.findByRole('alertdialog');
    const ignoreCalls = () =>
      network.calls.filter((call) => call.url.endsWith(`/transactions/${ID.rent}/ignore`));
    await user.click(within(ask).getByRole('button', { name: 'Ignorieren' }));
    expect(await within(ask).findByText('Wähle einen Grund.')).toBeInTheDocument();
    await user.click(within(ask).getByRole('radio', { name: 'Sonstiges' }));
    await user.click(within(ask).getByRole('button', { name: 'Ignorieren' }));
    expect(await within(ask).findByText('Schreib kurz, was es ist.')).toBeInTheDocument();
    expect(ignoreCalls()).toHaveLength(0);
    await user.type(within(ask).getByRole('textbox', { name: /Was ist es/ }), 'Kaution');
    await user.click(within(ask).getByRole('button', { name: 'Ignorieren' }));
    await waitFor(() => {
      expect(ignoreCalls()).toHaveLength(1);
    });
    expect(ignoreCalls()[0]?.body).toEqual({ reason: 'other', note: 'Kaution' });
  });

  it('hides the write actions from a read-only member', async () => {
    await renderBank('/bank', backend({ role: 'readonly' }));
    await screen.findByRole('table', { name: 'Bewegungen' });
    expect(screen.queryByRole('button', { name: /Kontoauszug importieren/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bewegung erfassen' })).toBeNull();
  });

  it('records a cash movement and sends the amount in cents', async () => {
    const user = userEvent.setup();
    const network = backend({ recordReply: () => json({}, 201) });
    await renderBank('/bank/record', network);
    const sheet = await screen.findByRole('dialog');
    await user.type(within(sheet).getByLabelText(/Betrag/), '12,50');
    await user.click(within(sheet).getByRole('button', { name: /Speichern/ }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'POST')).toBe(true);
    });
    const post = network.calls.find(
      (call) =>
        call.method === 'POST' && new URL(call.url).pathname === '/api/v1/bank/transactions',
    );
    expect(post?.body).toMatchObject({
      accountId: business.id,
      direction: 'out',
      amountCents: 1250,
      counterpartyName: null,
      reference: null,
    });
  });

  it('R-GOBD-08: a cash entry dated back asks for the reason and sends it', async () => {
    const user = userEvent.setup();
    const network = backend({ recordReply: () => json({}, 201) });
    await renderBank(`/bank/record?account=${ID.cash}`, network);
    const sheet = await screen.findByRole('dialog');
    // In time: no reason is asked.
    expect(within(sheet).queryByLabelText(/Grund für die Nacherfassung/)).toBeNull();
    const date = within(sheet).getByLabelText(/Datum/);
    await user.clear(date);
    await user.type(date, '02.01.2020');
    await user.tab();
    const reason = await within(sheet).findByLabelText(/Grund für die Nacherfassung/);
    await user.type(within(sheet).getByLabelText(/Betrag/), '12,50');
    await user.click(within(sheet).getByRole('button', { name: /Speichern/ }));
    expect(
      await within(sheet).findByText('Bitte gib an, warum du die Bewegung erst jetzt erfasst.'),
    ).toBeVisible();
    expect(network.calls.some((call) => call.method === 'POST')).toBe(false);

    await user.type(reason, 'Quittung lag im Handschuhfach');
    await user.click(within(sheet).getByRole('button', { name: /Speichern/ }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'POST')).toBe(true);
    });
    const post = network.calls.find((call) => call.method === 'POST');
    expect(post?.body).toMatchObject({
      accountId: ID.cash,
      bookingDate: '2020-01-02',
      lateReason: 'Quittung lag im Handschuhfach',
    });
  });
});
