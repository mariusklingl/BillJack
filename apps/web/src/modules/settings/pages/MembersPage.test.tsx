import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiFailure, json, noContent, renderSettingsPage, type Routes } from '../testing.tsx';
import { MembersPage } from './MembersPage.tsx';

const ME = '0190a000-0000-7000-8000-000000000001';
const TOM = '0190a000-0000-7000-8000-000000000002';
const member = (userId: string, name: string, role: 'owner' | 'member' | 'readonly') => ({
  userId,
  name,
  email: `${name.split(' ')[0]?.toLowerCase() ?? 'x'}@billjack.example`,
  initials: 'XX',
  role,
  joinedAt: '2027-01-02T08:00:00.000Z',
  twoFactorEnabled: true,
});
const invitation = {
  id: '0190a000-0000-7000-8000-000000000301',
  email: 'pruefung@billjack.example',
  role: 'readonly',
  invitedByName: 'Jana Petersen',
  createdAt: '2027-03-01T08:00:00.000Z',
  expiresAt: '2027-03-08T08:00:00.000Z',
};
const list = {
  members: [member(ME, 'Jana Petersen', 'owner'), member(TOM, 'Tom Berger', 'member')],
  invitations: [invitation],
};

const open = (routes: Routes, role: 'owner' | 'member' = 'owner') =>
  renderSettingsPage(MembersPage, { path: '/settings/members', role, routes });

describe('MembersPage', () => {
  it('lists members with role and marks the last owner and the own account', async () => {
    open({ 'GET workspace/members': json(list) });
    const table = await screen.findByRole('table', { name: 'Mitglieder' });
    expect(within(table).getByText('Jana Petersen (du)')).toBeInTheDocument();
    expect(within(table).getByText('Mitarbeit')).toBeInTheDocument();
    expect(within(table).getByText('Letzter Inhaber – nicht entfernbar')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Jana Petersen entfernen' })).toBeDisabled();
    const invitations = screen.getByRole('table', { name: 'Offene Einladungen' });
    expect(within(invitations).getByText('pruefung@billjack.example')).toBeInTheDocument();
  });

  it('shows an error with "Erneut versuchen"', async () => {
    open({ 'GET workspace/members': apiFailure(500, 'INTERNAL') });
    expect(await screen.findByRole('button', { name: 'Erneut versuchen' })).toBeInTheDocument();
  });

  it('a member does not get the members page in the navigation', async () => {
    open({ 'GET workspace/members': apiFailure(403, 'FORBIDDEN') }, 'member');
    await screen.findByRole('navigation', { name: 'Bereiche der Einstellungen' });
    expect(screen.queryByRole('link', { name: 'Mitglieder' })).not.toBeInTheDocument();
  });

  it('invites by e-mail address and role, then shows the link once', async () => {
    const user = userEvent.setup();
    const { network } = open({
      'GET workspace/members': json(list),
      'POST workspace/invitations': json(
        {
          invitation: { ...invitation, email: 'neu@billjack.example', role: 'member' },
          acceptUrl: 'https://billjack.example/invitation#token',
        },
        201,
      ),
    });
    await user.click(await screen.findByRole('button', { name: 'Mitglied einladen' }));
    const sheet = await screen.findByRole('dialog');
    await user.type(within(sheet).getByRole('textbox', { name: /^E-Mail-Adresse/ }), 'kaputt');
    await user.click(within(sheet).getByRole('button', { name: /Einladung anlegen/ }));
    expect(
      await within(sheet).findByText('Gib eine gültige E-Mail-Adresse ein.'),
    ).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'POST')).toBe(false);

    const field = within(sheet).getByRole('textbox', { name: /^E-Mail-Adresse/ });
    await user.clear(field);
    await user.type(field, 'neu@billjack.example');
    await user.click(within(sheet).getByRole('button', { name: /Einladung anlegen/ }));
    expect(
      await screen.findByDisplayValue('https://billjack.example/invitation#token'),
    ).toBeInTheDocument();
    expect(network.calls.find((call) => call.method === 'POST')?.body).toEqual({
      email: 'neu@billjack.example',
      role: 'member',
    });
  });

  it('changes a role after choosing it in a dialog', async () => {
    const user = userEvent.setup();
    const { network } = open({
      'GET workspace/members': json(list),
      [`PATCH workspace/members/${TOM}`]: json(member(TOM, 'Tom Berger', 'readonly')),
    });
    await user.click(await screen.findByRole('button', { name: 'Rolle ändern: Tom Berger' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('combobox', { name: 'Rolle' }));
    await user.click(await screen.findByRole('option', { name: 'Lesen' }));
    await user.click(within(dialog).getByRole('button', { name: 'Rolle speichern' }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'PATCH')).toBe(true);
    });
    expect(network.calls.find((call) => call.method === 'PATCH')?.body).toEqual({
      role: 'readonly',
    });
  });

  it('removes a member only after a confirmation', async () => {
    const user = userEvent.setup();
    const { network } = open({
      'GET workspace/members': json(list),
      [`DELETE workspace/members/${TOM}`]: noContent(),
    });
    await user.click(await screen.findByRole('button', { name: 'Tom Berger entfernen' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(network.calls.some((call) => call.method === 'DELETE')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Entfernen' }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'DELETE')).toBe(true);
    });
  });

  it('shows the answer of the server when the last owner cannot be demoted', async () => {
    const user = userEvent.setup();
    const two = {
      ...list,
      members: [member(ME, 'Jana Petersen', 'owner'), member(TOM, 'Tom Berger', 'owner')],
    };
    open({
      'GET workspace/members': json(two),
      [`DELETE workspace/members/${TOM}`]: apiFailure(409, 'LAST_OWNER'),
    });
    await user.click(await screen.findByRole('button', { name: 'Tom Berger entfernen' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Entfernen' }),
    );
    expect(await screen.findByText(/mindestens einen Inhaber/)).toBeInTheDocument();
  });

  it('withdraws an invitation after a confirmation', async () => {
    const user = userEvent.setup();
    const { network } = open({
      'GET workspace/members': json(list),
      [`DELETE workspace/invitations/${invitation.id}`]: noContent(),
    });
    await user.click(
      await screen.findByRole('button', {
        name: 'Einladung an pruefung@billjack.example zurückziehen',
      }),
    );
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Zurückziehen' }),
    );
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'DELETE')).toBe(true);
    });
  });
});
