import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  backend,
  camtAccount,
  cash,
  customAccount,
  EXAMPLE_IBAN,
  ID,
  renderBank,
  storedMapping,
} from './bank-test-kit.tsx';

const accountPosts = (network: ReturnType<typeof backend>) =>
  network.calls.filter(
    (call) =>
      new URL(call.url).pathname.startsWith('/api/v1/bank/accounts') && call.method !== 'GET',
  );

describe('AccountSheet', () => {
  it('creates a bank account with a normalized IBAN and the import profile', async () => {
    const user = userEvent.setup();
    const network = backend({ accounts: [], transactions: [] });
    await renderBank('/bank', network);
    await user.click(
      (await screen.findAllByRole('button', { name: /Konto anlegen|Bankkonto anlegen/ }))[0]!,
    );
    const sheet = await screen.findByRole('dialog');
    await user.type(within(sheet).getByLabelText(/^Name/), 'Zweitkonto');
    await user.type(within(sheet).getByLabelText(/^IBAN/), 'de89 3704 0044 0532 0130 00');
    await user.click(within(sheet).getByRole('button', { name: /Konto anlegen/ }));
    await waitFor(() => {
      expect(accountPosts(network)).toHaveLength(1);
    });
    expect(accountPosts(network)[0]?.body).toMatchObject({
      name: 'Zweitkonto',
      kind: 'bank',
      iban: EXAMPLE_IBAN,
      importProfile: 'n26_csv',
      openingBalanceCents: 0,
      bankBalanceCents: null,
      bankBalanceDate: null,
    });
  });

  it('says what is wrong with an IBAN before anything is sent', async () => {
    const user = userEvent.setup();
    const network = backend({ accounts: [], transactions: [] });
    await renderBank('/bank', network);
    await user.click((await screen.findAllByRole('button', { name: /Bankkonto anlegen/ }))[0]!);
    const sheet = await screen.findByRole('dialog');
    await user.type(within(sheet).getByLabelText(/^Name/), 'Zweitkonto');
    await user.type(within(sheet).getByLabelText(/^IBAN/), 'DE00 1234');
    await user.click(within(sheet).getByRole('button', { name: /Konto anlegen/ }));
    expect(await within(sheet).findByText('Das ist keine gültige IBAN.')).toBeInTheDocument();
    expect(accountPosts(network)).toHaveLength(0);
  });

  it('locks the IBAN of an account that has movements', async () => {
    const user = userEvent.setup();
    await renderBank('/bank?account=01939c4e-0000-7000-8000-000000000a01');
    await user.click(await screen.findByRole('button', { name: 'Konto bearbeiten' }));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByLabelText(/^IBAN/)).toHaveAttribute('readonly');
    expect(
      within(sheet).getByText('Nicht mehr änderbar – es gibt schon Bewegungen.'),
    ).toBeInTheDocument();
  });

  it('creates an account read by CAMT.053 when that format is chosen', async () => {
    const user = userEvent.setup();
    const network = backend({ accounts: [], transactions: [] });
    await renderBank('/bank', network);
    await user.click((await screen.findAllByRole('button', { name: /Bankkonto anlegen/ }))[0]!);
    const sheet = await screen.findByRole('dialog');
    await user.type(within(sheet).getByLabelText(/^Name/), 'Sparkonto');
    await user.type(within(sheet).getByLabelText(/^IBAN/), 'DE48990123451000000001');
    await user.click(within(sheet).getByRole('combobox', { name: /Importformat/ }));
    await user.click(await screen.findByRole('option', { name: 'CAMT.053 · XML (alle Banken)' }));
    await user.click(within(sheet).getByRole('button', { name: /Konto anlegen/ }));
    await waitFor(() => {
      expect(accountPosts(network)).toHaveLength(1);
    });
    expect(accountPosts(network)[0]?.body).toMatchObject({
      name: 'Sparkonto',
      iban: 'DE48990123451000000001',
      importProfile: 'camt053',
    });
  });

  it('switches the import format of an existing account', async () => {
    const user = userEvent.setup();
    const network = backend({ accounts: [camtAccount, cash] });
    await renderBank(`/bank?account=${camtAccount.id}`, network);
    await user.click(await screen.findByRole('button', { name: 'Konto bearbeiten' }));
    const sheet = await screen.findByRole('dialog');
    const format = within(sheet).getByRole('combobox', { name: /Importformat/ });
    expect(format).toHaveTextContent('CAMT.053 · XML (alle Banken)');
    await user.click(format);
    await user.click(await screen.findByRole('option', { name: 'N26 · CSV' }));
    await user.click(within(sheet).getByRole('button', { name: /Speichern/ }));
    await waitFor(() => {
      expect(accountPosts(network)).toHaveLength(1);
    });
    expect(accountPosts(network)[0]).toMatchObject({
      method: 'PATCH',
      body: { importProfile: 'n26_csv' },
    });
  });

  it('offers the CSV with own column mapping as an import format (9.2b)', async () => {
    const user = userEvent.setup();
    const network = backend({ accounts: [camtAccount, cash] });
    await renderBank(`/bank?account=${camtAccount.id}`, network);
    await user.click(await screen.findByRole('button', { name: 'Konto bearbeiten' }));
    const sheet = await screen.findByRole('dialog');
    await user.click(within(sheet).getByRole('combobox', { name: /Importformat/ }));
    await user.click(await screen.findByRole('option', { name: 'CSV (eigene Zuordnung)' }));
    await user.click(within(sheet).getByRole('button', { name: /Speichern/ }));
    await waitFor(() => {
      expect(accountPosts(network)).toHaveLength(1);
    });
    expect(accountPosts(network)[0]).toMatchObject({
      method: 'PATCH',
      body: { importProfile: 'custom_csv' },
    });
  });

  it('shows the stored column mapping and leads to mapping it anew', async () => {
    const user = userEvent.setup();
    const network = backend({ accounts: [customAccount, cash], mapping: storedMapping });
    const { router } = await renderBank(`/bank?account=${ID.custom}`, network);
    await user.click(await screen.findByRole('button', { name: 'Konto bearbeiten' }));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByRole('combobox', { name: /Importformat/ })).toHaveTextContent(
      'CSV (eigene Zuordnung)',
    );
    const summary = within(sheet).getByRole('region', { name: 'Aktuelle Spaltenzuordnung' });
    expect(
      await within(summary).findByText('Festgelegt am 01.03.2027 von Jana Petersen'),
    ).toBeInTheDocument();
    expect(
      within(summary).getByText('Buchungstag, Wertstellung, Empfänger, Verwendungszweck, Betrag'),
    ).toBeInTheDocument();
    await user.click(within(summary).getByRole('button', { name: 'Zuordnung neu festlegen' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/bank/import');
    });
    expect(router.state.location.search).toMatchObject({ account: ID.custom, remap: 1 });
    expect(accountPosts(network)).toHaveLength(0);
  });

  it('says that a custom account has no mapping yet', async () => {
    const user = userEvent.setup();
    await renderBank(`/bank?account=${ID.custom}`, backend({ accounts: [customAccount, cash] }));
    await user.click(await screen.findByRole('button', { name: 'Konto bearbeiten' }));
    const sheet = await screen.findByRole('dialog');
    expect(
      await within(sheet).findByText('Noch keine – du legst sie beim ersten Import fest.'),
    ).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'Zuordnung neu festlegen' })).toBeNull();
  });
});
