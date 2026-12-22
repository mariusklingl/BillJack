import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiFailure, json, renderSettingsPage, type Routes } from '../testing.tsx';
import { UnitsPage } from './UnitsPage.tsx';

const unit = (n: number, label: string) => ({
  id: `0190a000-0000-7000-8000-00000000010${String(n)}`,
  label,
});
const units = { items: [unit(1, 'Stück'), unit(2, 'Stunden'), unit(3, 'Tage')] };

const company = {
  name: 'Nordlicht Webstudio',
  nameAddition: null,
  owner: 'Jana Petersen',
  legalForm: null,
  street: 'Beispielweg 1',
  zip: '24103',
  city: 'Kiel',
  country: 'DE',
  phone: null,
  email: null,
  website: null,
  taxNumber: '12/345/67890',
  vatId: null,
  defaultPaymentTermDays: 14,
  writeoffLimitCents: 100,
  coverageGapDays: 10,
  staleImportDays: 14,
  defaultUnitId: null,
  logo: null,
  ownPrivateIbans: [],
  missing: [],
  updatedAt: null,
};

const open = (routes: Routes, role: 'owner' | 'member' = 'owner') =>
  renderSettingsPage(UnitsPage, {
    path: '/settings/units',
    role,
    routes: { 'GET /company': json(company), ...routes },
  });

const labels = () =>
  screen
    .getAllByRole('textbox', { name: /^Bezeichnung der Einheit/ })
    .map((input) => (input as HTMLInputElement).value);

describe('UnitsPage', () => {
  it('lists the units in order; a member reads but cannot change', async () => {
    open({ 'GET /units': json(units) }, 'member');
    await screen.findByRole('textbox', { name: 'Bezeichnung der Einheit 1' });
    expect(labels()).toEqual(['Stück', 'Stunden', 'Tage']);
    expect(screen.queryByRole('button', { name: 'Hinzufügen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Speichern' })).not.toBeInTheDocument();
  });

  it('shows an error with "Erneut versuchen"', async () => {
    open({ 'GET /units': apiFailure(500, 'INTERNAL') });
    expect(await screen.findByRole('button', { name: 'Erneut versuchen' })).toBeInTheDocument();
  });

  it('says so when the list is empty', async () => {
    open({ 'GET /units': json({ items: [] }) });
    expect(await screen.findByText('Noch keine Einheiten')).toBeInTheDocument();
  });

  it('adds, moves with the keyboard buttons and removes – and sends the whole list once', async () => {
    const user = userEvent.setup();
    const { network } = open({
      'GET /units': json(units),
      'PUT /units': (call) =>
        json({
          items: (call.body as { items: { label: string }[] }).items.map((item, i) => ({
            id: `0190a000-0000-7000-8000-0000000002${String(i)}0`,
            label: item.label,
          })),
        }),
    });
    await screen.findByRole('textbox', { name: 'Bezeichnung der Einheit 1' });
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeDisabled();

    await user.type(screen.getByRole('textbox', { name: 'Neue Einheit' }), 'Wochen');
    await user.click(screen.getByRole('button', { name: 'Hinzufügen' }));
    await user.click(screen.getByRole('button', { name: 'Einheit Tage nach oben' }));
    await user.click(screen.getByRole('button', { name: 'Einheit Stück entfernen' }));
    expect(labels()).toEqual(['Tage', 'Stunden', 'Wochen']);

    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => {
      expect(network.calls.filter((call) => call.method === 'PUT')).toHaveLength(1);
    });
    const put = network.calls.find((call) => call.method === 'PUT');
    expect(put?.body).toEqual({
      items: [
        { id: units.items[2]?.id, label: 'Tage' },
        { id: units.items[1]?.id, label: 'Stunden' },
        { label: 'Wochen' },
      ],
    });
  });

  it('refuses an empty and a duplicate label at the row and sends nothing', async () => {
    const user = userEvent.setup();
    const { network } = open({ 'GET /units': json(units) });
    const first = await screen.findByRole('textbox', { name: 'Bezeichnung der Einheit 1' });
    await user.clear(first);
    await user.type(
      screen.getByRole('textbox', { name: 'Bezeichnung der Einheit 2' }),
      '{Backspace}n',
    );
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Gib eine Bezeichnung ein.')).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'PUT')).toBe(false);

    await user.type(first, 'stunden');
    await user.clear(screen.getByRole('textbox', { name: 'Bezeichnung der Einheit 2' }));
    await user.type(screen.getByRole('textbox', { name: 'Bezeichnung der Einheit 2' }), 'Stunden');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Diese Bezeichnung gibt es schon.')).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'PUT')).toBe(false);
  });

  it('a new unit cannot be added twice', async () => {
    const user = userEvent.setup();
    open({ 'GET /units': json(units) });
    await user.type(await screen.findByRole('textbox', { name: 'Neue Einheit' }), 'tage');
    await user.click(screen.getByRole('button', { name: 'Hinzufügen' }));
    expect(await screen.findByText('Diese Bezeichnung gibt es schon.')).toBeInTheDocument();
    expect(labels()).toEqual(['Stück', 'Stunden', 'Tage']);
  });

  it('chooses the default unit and saves the company with it', async () => {
    const user = userEvent.setup();
    const { network } = open({
      'GET /units': json(units),
      'PUT /company': (call) =>
        json({ ...company, defaultUnitId: (call.body as { defaultUnitId: string }).defaultUnitId }),
    });
    await user.click(await screen.findByRole('combobox', { name: 'Standard-Einheit' }));
    await user.click(await screen.findByRole('option', { name: 'Stunden' }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'PUT')).toBe(true);
    });
    const put = network.calls.find((call) => call.method === 'PUT');
    expect(put?.body).toMatchObject({
      defaultUnitId: units.items[1]?.id,
      name: 'Nordlicht Webstudio',
    });
    expect(within(document.body).getByText('Standard-Einheit gespeichert')).toBeInTheDocument();
  });
});
