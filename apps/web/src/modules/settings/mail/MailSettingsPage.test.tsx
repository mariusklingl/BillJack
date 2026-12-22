import type { MailAccount } from '@billjack/contracts';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiFailure, json, pageHeading, renderSettingsPage, type Routes } from '../testing.tsx';
import { MailSettingsPage } from './MailSettingsPage.tsx';

const account = (overrides: Partial<MailAccount> = {}): MailAccount => ({
  id: '0190a000-0000-7000-8000-000000000801',
  fromName: 'Nordlicht Webstudio',
  fromEmail: 'hallo@billjack.example',
  smtp: {
    host: 'smtp.billjack.example',
    port: 465,
    security: 'tls',
    username: 'hallo@billjack.example',
  },
  hasSmtpSecret: true,
  imap: null,
  hasImapSecret: false,
  bccSelf: false,
  verifiedAt: null,
  updatedAt: '2027-03-05T09:30:00.000Z',
  ...overrides,
});

const open = (routes: Routes) =>
  renderSettingsPage(MailSettingsPage, { path: '/settings/mail', routes });

const fill = async (label: RegExp, value: string) => {
  const input = screen.getByLabelText(label);
  await userEvent.clear(input);
  await userEvent.type(input, value);
};

describe('MailSettingsPage (MAIL-01)', () => {
  it('sets up a new mailbox; the password is sent once and never shown', async () => {
    const saved = account();
    const { network } = open({
      'GET delivery/account': json({ account: null }),
      'PUT delivery/account': json(saved),
    });
    await pageHeading('E-Mail-Versand');
    expect(await screen.findByText('Noch kein Postfach eingerichtet')).toBeInTheDocument();
    await fill(/^Name/, 'Nordlicht Webstudio');
    await fill(/^E-Mail-Adresse/, 'hallo@billjack.example');
    await fill(/^Server/, 'smtp.billjack.example');
    await fill(/^Benutzername/, 'hallo@billjack.example');
    await fill(/^Passwort/, 'Erfunden-Geheim-2027');
    await userEvent.click(screen.getByRole('button', { name: /^Speichern/ }));
    expect(await screen.findByText('Postfach gespeichert')).toBeInTheDocument();
    const put = network.calls.find((call) => call.method === 'PUT');
    expect(put?.body).toEqual({
      fromName: 'Nordlicht Webstudio',
      fromEmail: 'hallo@billjack.example',
      bccSelf: false,
      smtp: {
        host: 'smtp.billjack.example',
        port: 465,
        security: 'tls',
        username: 'hallo@billjack.example',
        password: 'Erfunden-Geheim-2027',
      },
      imap: null,
    });
    await waitFor(() => {
      expect(screen.getByLabelText(/^Passwort/)).toHaveValue('');
    });
    expect(await screen.findByText('Gespeichert, aber noch nicht getestet')).toBeInTheDocument();
  });

  it('needs a password for a new mailbox, keeps a stored one when left empty', async () => {
    const { network } = open({
      'GET delivery/account': json({ account: account() }),
      'PUT delivery/account': json(account({ bccSelf: true })),
    });
    expect(
      await screen.findByText('Gespeichert. Leer lassen, um es zu behalten.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch', { name: /Kopie an mich/ }));
    await userEvent.click(screen.getByRole('button', { name: /^Speichern/ }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'PUT')).toBe(true);
    });
    const put = network.calls.find((call) => call.method === 'PUT');
    expect(put?.body).toMatchObject({ bccSelf: true, smtp: { password: null } });
  });

  it('refuses an empty password without a stored one before calling the server', async () => {
    const { network } = open({ 'GET delivery/account': json({ account: null }) });
    await screen.findByText('Noch kein Postfach eingerichtet');
    await fill(/^Name/, 'Nordlicht Webstudio');
    await fill(/^E-Mail-Adresse/, 'hallo@billjack.example');
    await fill(/^Server/, 'smtp.billjack.example');
    await fill(/^Benutzername/, 'hallo');
    await userEvent.click(screen.getByRole('button', { name: /^Speichern/ }));
    expect(await screen.findByText('Gib das Passwort ein.')).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'PUT')).toBe(false);
  });

  it('puts a refused server (internal address) at the server field', async () => {
    open({
      'GET delivery/account': json({ account: account() }),
      'PUT delivery/account': apiFailure(422, 'MAIL_HOST_REJECTED', {
        server: 'smtp',
        reason: 'host_not_allowed',
      }),
    });
    await screen.findByText('Gespeichert, aber noch nicht getestet');
    await fill(/^Server/, '10.0.0.5');
    await userEvent.click(screen.getByRole('button', { name: /^Speichern/ }));
    expect(
      await screen.findByText(
        'Dieser Server liegt in einem internen Netz und darf nicht verwendet werden.',
      ),
    ).toBeInTheDocument();
  });

  it('puts a missing password named by the server at the password field', async () => {
    open({
      'GET delivery/account': json({ account: account() }),
      'PUT delivery/account': apiFailure(400, 'VALIDATION_FAILED', {
        issues: [{ path: 'smtp.password', message: 'Enter the password again' }],
      }),
    });
    await screen.findByText('Gespeichert, aber noch nicht getestet');
    await fill(/^Server/, 'mail.billjack.example');
    await userEvent.click(screen.getByRole('button', { name: /^Speichern/ }));
    expect(await screen.findByText('Gib das Passwort ein.')).toBeInTheDocument();
  });

  it('tests the connection and reports success', async () => {
    const verified = account({ verifiedAt: '2027-03-05T09:31:00.000Z' });
    open({
      'GET delivery/account': json({ account: account() }),
      'POST delivery/account/test': json({
        ok: true,
        smtp: { ok: true, failure: null },
        imap: null,
        account: verified,
      }),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Verbindung testen' }));
    expect(await screen.findByText('Verbindung funktioniert')).toBeInTheDocument();
    expect(await screen.findByText(/^Verbindung geprüft/)).toBeInTheDocument();
  });

  it('explains a failed test in German without any password', async () => {
    open({
      'GET delivery/account': json({ account: account() }),
      'POST delivery/account/test': json({
        ok: false,
        smtp: {
          ok: false,
          failure: { kind: 'auth_failed', detail: '535 5.7.8 Authentication failed' },
        },
        imap: null,
        account: account(),
      }),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Verbindung testen' }));
    expect(await screen.findByText('Die Verbindung hat nicht geklappt.')).toBeInTheDocument();
    expect(
      screen.getByText(/Postausgang: Benutzername oder Passwort stimmen nicht\./),
    ).toBeInTheDocument();
    expect(screen.getByText(/535 5\.7\.8 Authentication failed/)).toBeInTheDocument();
  });

  it('shows IMAP fields only when filing is switched on', async () => {
    open({ 'GET delivery/account': json({ account: account() }) });
    await screen.findByText('Gespeichert, aber noch nicht getestet');
    expect(screen.queryByLabelText(/^Ordner/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch', { name: /Kopie im Postfach ablegen/ }));
    expect(screen.getByLabelText(/^Ordner/)).toHaveValue('Sent');
  });

  it('shows a load error with "Erneut versuchen"', async () => {
    open({ 'GET delivery/account': apiFailure(500, 'INTERNAL') });
    expect(await screen.findByRole('button', { name: 'Erneut versuchen' })).toBeInTheDocument();
  });
});
