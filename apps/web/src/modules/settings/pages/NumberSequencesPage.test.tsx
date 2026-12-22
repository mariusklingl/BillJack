import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiFailure, json, renderSettingsPage, type Routes } from '../testing.tsx';
import { NumberSequencesPage } from './NumberSequencesPage.tsx';

const list = {
  items: [
    {
      type: 'invoice',
      format: 'RE-%YYYY-%NUMBER',
      nextValue: 2048,
      preview: 'RE-2027-2048',
      updatedAt: null,
    },
    {
      type: 'correction',
      format: 'GU-%NUMBER',
      nextValue: 1004,
      preview: 'GU-1004',
      updatedAt: null,
    },
    { type: 'contact', format: 'K-%NUMBER', nextValue: 1001, preview: 'K-1001', updatedAt: null },
    { type: 'product', format: 'P-%NUMBER', nextValue: 106, preview: 'P-106', updatedAt: null },
  ],
};

const open = (routes: Routes, role: 'owner' | 'member' = 'owner') =>
  renderSettingsPage(NumberSequencesPage, { path: '/settings/number-sequences', role, routes });

const editInvoice = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole('button', { name: 'Bearbeiten: Rechnungen' }));
  return screen.findByRole('dialog');
};

describe('NumberSequencesPage', () => {
  it('lists all four kinds with format, next number and preview (also the defaults)', async () => {
    open({ 'GET /number-sequences': json(list) });
    const table = await screen.findByRole('table', { name: 'Nummernkreise' });
    expect(within(table).getByText('RE-2027-2048')).toBeInTheDocument();
    expect(within(table).getByText('Kontakte')).toBeInTheDocument();
    expect(within(table).getByText('K-1001')).toBeInTheDocument();
    expect(within(table).getAllByRole('row')).toHaveLength(5);
  });

  it('shows an error with "Erneut versuchen"', async () => {
    open({ 'GET /number-sequences': apiFailure(500, 'INTERNAL') });
    expect(await screen.findByRole('button', { name: 'Erneut versuchen' })).toBeInTheDocument();
  });

  it('a member reads the list and has no edit action', async () => {
    open({ 'GET /number-sequences': json(list) }, 'member');
    await screen.findByRole('table', { name: 'Nummernkreise' });
    expect(screen.queryByRole('button', { name: /Bearbeiten/ })).not.toBeInTheDocument();
  });

  it('R-NUM-03: shows the preview while typing and refuses a format without %NUMBER at the field', async () => {
    const user = userEvent.setup();
    const { network } = open({ 'GET /number-sequences': json(list) });
    const dialog = await editInvoice(user);
    expect(within(dialog).getByText('Die Zahl kann nur erhöht werden.')).toBeInTheDocument();
    const format = within(dialog).getByLabelText(/^Format/);
    await user.clear(format);
    await user.type(format, 'X-%NUMBER');
    expect(within(dialog).getByText('X-2048')).toBeInTheDocument();
    expect(within(dialog).getByText('X-2049')).toBeInTheDocument();
    await user.clear(format);
    await user.type(format, 'RE-%YYYY');
    await user.click(within(dialog).getByRole('button', { name: /Speichern/ }));
    expect(
      await within(dialog).findByText(/Das Format muss genau einmal %NUMBER enthalten/),
    ).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'PUT')).toBe(false);
  });

  it('R-NUM-04: the next number cannot be lowered – the message sits at the field and nothing is sent', async () => {
    const user = userEvent.setup();
    const { network } = open({ 'GET /number-sequences': json(list) });
    const dialog = await editInvoice(user);
    const next = within(dialog).getByLabelText(/^Nächste Zahl/);
    expect(within(dialog).getByText('Mindestens 2048.')).toBeInTheDocument();
    await user.clear(next);
    await user.type(next, '2000');
    await user.click(within(dialog).getByRole('button', { name: /Speichern/ }));
    expect(
      await within(dialog).findByText(
        'Die Zahl darf nicht kleiner werden. Gib mindestens 2048 ein.',
      ),
    ).toBeInTheDocument();
    expect(next).toHaveAttribute('aria-invalid', 'true');
    expect(network.calls.some((call) => call.method === 'PUT')).toBe(false);
  });

  it('R-NUM-04: NUMBER_SEQUENCE_NOT_INCREASING from the server lands at the field, too', async () => {
    const user = userEvent.setup();
    open({
      'GET /number-sequences': json(list),
      'PUT /number-sequences/invoice': apiFailure(422, 'NUMBER_SEQUENCE_NOT_INCREASING'),
    });
    const dialog = await editInvoice(user);
    const next = within(dialog).getByLabelText(/^Nächste Zahl/);
    await user.clear(next);
    await user.type(next, '2100');
    await user.click(within(dialog).getByRole('button', { name: /Speichern/ }));
    expect(
      await within(dialog).findByText(
        'Die Zahl darf nicht kleiner werden. Gib mindestens 2048 ein.',
      ),
    ).toBeInTheDocument();
  });

  it('NUMBER_FORMAT_INVALID from the server lands at the format field', async () => {
    const user = userEvent.setup();
    open({
      'GET /number-sequences': json(list),
      'PUT /number-sequences/invoice': apiFailure(422, 'NUMBER_FORMAT_INVALID'),
    });
    const dialog = await editInvoice(user);
    await user.click(within(dialog).getByRole('button', { name: /Speichern/ }));
    expect(await within(dialog).findByText(/Das Format muss genau einmal/)).toBeInTheDocument();
  });

  it('saves a raised number and closes the sheet', async () => {
    const user = userEvent.setup();
    const { network } = open({
      'GET /number-sequences': json(list),
      'PUT /number-sequences/invoice': json({ ...list.items[0], nextValue: 2100 }),
    });
    const dialog = await editInvoice(user);
    const next = within(dialog).getByLabelText(/^Nächste Zahl/);
    await user.clear(next);
    await user.type(next, '2100');
    await user.click(within(dialog).getByRole('button', { name: /Speichern/ }));
    await waitFor(() => {
      expect(network.calls.find((call) => call.method === 'PUT')?.body).toEqual({
        format: 'RE-%YYYY-%NUMBER',
        nextValue: 2100,
      });
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('a default range opens like any other, with its default values', async () => {
    const user = userEvent.setup();
    open({ 'GET /number-sequences': json(list) });
    await user.click(await screen.findByRole('button', { name: 'Bearbeiten: Kontakte' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/^Format/)).toHaveValue('K-%NUMBER');
    expect(within(dialog).getByLabelText(/^Nächste Zahl/)).toHaveValue(1001);
  });
});
