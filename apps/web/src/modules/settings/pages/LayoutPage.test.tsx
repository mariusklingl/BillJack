import { DEFAULT_LAYOUT_SETTINGS } from '@billjack/contracts';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiFailure, json, renderSettingsPage, type Routes } from '../testing.tsx';
import { LayoutPage } from './LayoutPage.tsx';

const saved = { ...DEFAULT_LAYOUT_SETTINGS, updatedAt: null };

const open = (routes: Routes, role: 'owner' | 'member' = 'owner') =>
  renderSettingsPage(LayoutPage, { path: '/settings/layout', role, routes });

describe('LayoutPage', () => {
  it('shows the settings and the preview with example data', async () => {
    open({ 'GET /layout': json(saved) });
    expect(await screen.findByRole('radio', { name: 'Links' })).toBeChecked();
    expect(screen.getByRole('switch', { name: /^Falz- und Lochmarken/ })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: 'Bankverbindung' })).toBeChecked();
    expect(screen.getByRole('article', { name: /Rechnung RE-1001/ })).toBeInTheDocument();
    expect(screen.getByText('Musterbank')).toBeInTheDocument();
  });

  it('shows an error with "Erneut versuchen"', async () => {
    open({ 'GET /layout': apiFailure(500, 'INTERNAL') });
    expect(await screen.findByRole('button', { name: 'Erneut versuchen' })).toBeInTheDocument();
  });

  it('a member sees the settings but cannot change or save them', async () => {
    open({ 'GET /layout': json(saved) }, 'member');
    const bank = await screen.findByRole('switch', { name: 'Bankverbindung' });
    expect(bank).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Speichern' })).not.toBeInTheDocument();
  });

  it('the preview follows the switches at once; saving sends the whole record with a lower-case colour', async () => {
    const user = userEvent.setup();
    const { network } = open({
      'GET /layout': json(saved),
      'PUT /layout': (call) =>
        json({ ...(call.body as object), updatedAt: '2027-03-05T10:00:00.000Z' }),
    });
    await screen.findByRole('switch', { name: 'Bankverbindung' });
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeDisabled();

    await user.click(screen.getByRole('switch', { name: 'Bankverbindung' }));
    expect(screen.queryByText('Musterbank')).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Rechts' }));
    await user.click(screen.getByRole('radio', { name: 'Weinrot' }));
    await user.click(screen.getByRole('button', { name: 'Speichern' }));

    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'PUT')).toBe(true);
    });
    const body = network.calls.find((call) => call.method === 'PUT')?.body as {
      accentColor: string;
    };
    expect(body).toMatchObject({ footerBank: false, logoPosition: 'right' });
    expect(body.accentColor).toMatch(/^#[0-9a-f]{6}$/);
    expect(body.accentColor).not.toBe(DEFAULT_LAYOUT_SETTINGS.accentColor);
  });

  it('discarding restores the saved values', async () => {
    const user = userEvent.setup();
    open({ 'GET /layout': json(saved) });
    await user.click(await screen.findByRole('switch', { name: /^Falz- und Lochmarken/ }));
    expect(screen.getByText('Nicht gespeicherte Änderungen')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Verwerfen' }));
    expect(screen.getByRole('switch', { name: /^Falz- und Lochmarken/ })).not.toBeChecked();
  });
});
