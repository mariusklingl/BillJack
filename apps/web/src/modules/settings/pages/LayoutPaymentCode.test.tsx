// R-PAY-01: the switch "GiroCode auf Rechnungen drucken" on the letterhead page.
import { DEFAULT_LAYOUT_SETTINGS } from '@billjack/contracts';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { json, renderSettingsPage, type Routes } from '../testing.tsx';
import { LayoutPage } from './LayoutPage.tsx';

const saved = { ...DEFAULT_LAYOUT_SETTINGS, updatedAt: null };
const SWITCH = /^GiroCode auf Rechnungen drucken/;

const open = (routes: Routes, role: 'owner' | 'member' = 'owner') =>
  renderSettingsPage(LayoutPage, { path: '/settings/layout', role, routes });

describe('LayoutPage – GiroCode (R-PAY-01)', () => {
  it('shows the switch on by default, with what it does', async () => {
    open({ 'GET /layout': json(saved) });
    const toggle = await screen.findByRole('switch', { name: SWITCH });
    expect(toggle).toBeChecked();
    expect(screen.getByText(/Banking-App/)).toBeInTheDocument();
  });

  it('switching it off is saved with the letterhead', async () => {
    const user = userEvent.setup();
    const { network } = open({
      'GET /layout': json(saved),
      'PUT /layout': (call) =>
        json({ ...(call.body as object), updatedAt: '2027-03-05T10:00:00.000Z' }),
    });
    await user.click(await screen.findByRole('switch', { name: SWITCH }));
    expect(screen.getByText('Nicht gespeicherte Änderungen')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'PUT')).toBe(true);
    });
    const body = network.calls.find((call) => call.method === 'PUT')?.body;
    expect(body).toMatchObject({ paymentCode: false, footerBank: true });
  });

  it('a stored "off" is shown as off', async () => {
    open({ 'GET /layout': json({ ...saved, paymentCode: false }) });
    expect(await screen.findByRole('switch', { name: SWITCH })).not.toBeChecked();
  });

  it('a member cannot change it', async () => {
    open({ 'GET /layout': json(saved) }, 'member');
    expect(await screen.findByRole('switch', { name: SWITCH })).toBeDisabled();
  });
});
