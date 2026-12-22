// The inbox settings in the browser (MAIL-08): only with IMAP access, folders and
// interval saved as the contract wants them, "jetzt abrufen" only for a switched-on inbox, the
// last failure in German.
import type { InboxSettings } from '@billjack/contracts';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiFailure, json, pageHeading, renderSettingsPage, type Routes } from '../testing.tsx';
import { InboxSettingsPage } from './InboxSettingsPage.tsx';

const settings = (overrides: Partial<InboxSettings> = {}): InboxSettings => ({
  imapAvailable: true,
  mailbox: {
    id: '0190a000-0000-7000-8000-000000000901',
    enabled: true,
    folders: ['INBOX'],
    intervalMinutes: 15,
    senderFilter: 'all',
    updatedAt: '2027-03-05T09:30:00.000Z',
  },
  status: {
    lastFetchAt: '2027-03-05T09:30:00.000Z',
    lastSuccessAt: '2027-03-05T09:30:00.000Z',
    lastFailure: null,
    pending: false,
    filteredLastRun: 0,
    deferredLastRun: 0,
  },
  filtered: [],
  ...overrides,
});

const open = (routes: Routes) =>
  renderSettingsPage(InboxSettingsPage, { path: '/settings/inbox', routes });

describe('InboxSettingsPage (MAIL-08)', () => {
  it('asks for IMAP access first', async () => {
    open({ 'GET inbox/settings': json(settings({ imapAvailable: false, mailbox: null })) });
    await pageHeading('Posteingang');
    expect(await screen.findByText('Erst den IMAP-Zugang einrichten')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Zum E-Mail-Versand' })).toHaveAttribute(
      'href',
      '/settings/mail',
    );
  });

  it('saves folders and interval as the contract wants them', async () => {
    const { network } = open({
      'GET inbox/settings': json(settings({ mailbox: null })),
      'PUT inbox/settings': json(settings()),
    });
    await pageHeading('Posteingang');
    expect(await screen.findByText(/Noch nicht abgerufen|Zuletzt/u)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch', { name: /Posteingang abrufen/u }));
    const folders = screen.getByLabelText(/^Ordner/u);
    await userEvent.clear(folders);
    await userEvent.type(folders, 'INBOX, Rechnungen');
    await userEvent.click(screen.getByRole('button', { name: /^Speichern/u }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'PUT')).toBe(true);
    });
    expect(network.calls.find((call) => call.method === 'PUT')?.body).toEqual({
      enabled: true,
      folders: ['INBOX', 'Rechnungen'],
      intervalMinutes: 15,
      senderFilter: 'all',
    });
    expect(await screen.findByText('Posteingang gespeichert')).toBeInTheDocument();
  });

  it('refuses a folder twice before calling the server', async () => {
    const { network } = open({ 'GET inbox/settings': json(settings()) });
    const folders = await screen.findByLabelText(/^Ordner/u);
    await userEvent.clear(folders);
    await userEvent.type(folders, 'INBOX, INBOX');
    await userEvent.click(screen.getByRole('button', { name: /^Speichern/u }));
    expect(await screen.findByText('Jeden Ordner nur einmal.')).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'PUT')).toBe(false);
  });

  it('starts a fetch now and shows that it is queued', async () => {
    const { network } = open({
      'GET inbox/settings': json(settings()),
      'POST inbox/fetch': json(
        {
          status: {
            lastFetchAt: '2027-03-05T09:30:00.000Z',
            lastSuccessAt: '2027-03-05T09:30:00.000Z',
            lastFailure: null,
            pending: true,
            filteredLastRun: 0,
            deferredLastRun: 0,
          },
        },
        202,
      ),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Jetzt abrufen' }));
    expect(await screen.findByText('Abruf gestartet')).toBeInTheDocument();
    expect(network.calls.filter((call) => call.method === 'POST')).toHaveLength(1);
    expect(await screen.findByText(/Ein Abruf läuft gleich\./u)).toBeInTheDocument();
  });

  it('does not fetch while the inbox is switched off', async () => {
    const off = settings();
    const { network } = open({
      'GET inbox/settings': json({ ...off, mailbox: { ...off.mailbox, enabled: false } }),
      'POST inbox/fetch': apiFailure(409, 'INBOX_DISABLED'),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Jetzt abrufen' }));
    expect(network.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('explains the last failure in German', async () => {
    open({
      'GET inbox/settings': json(
        settings({
          status: {
            lastFetchAt: '2027-03-05T09:30:00.000Z',
            lastSuccessAt: null,
            lastFailure: { kind: 'auth_failed', detail: 'LOGIN failed' },
            pending: false,
            filteredLastRun: 0,
            deferredLastRun: 0,
          },
        }),
      ),
    });
    expect(await screen.findByText('Der letzte Abruf hat nicht geklappt.')).toBeInTheDocument();
    expect(
      screen.getByText(
        /Benutzername oder Passwort stimmen nicht\. Antwort des Servers: LOGIN failed/u,
      ),
    ).toBeInTheDocument();
  });

  it('shows a load error with "Erneut versuchen"', async () => {
    open({ 'GET inbox/settings': apiFailure(500, 'INTERNAL') });
    expect(await screen.findByRole('button', { name: 'Erneut versuchen' })).toBeInTheDocument();
  });

  it('the sender filter is saved, explained as a filter and not as proof', async () => {
    const { network } = open({
      'GET inbox/settings': json(settings()),
      'PUT inbox/settings': json(settings()),
    });
    await pageHeading('Posteingang');
    expect(
      await screen.findByText(/eine Absenderadresse lässt sich fälschen/u),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: /^Absender/u }));
    await userEvent.click(await screen.findByRole('option', { name: 'Nur bekannte Kontakte' }));
    await userEvent.click(screen.getByRole('button', { name: /^Speichern/u }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'PUT')).toBe(true);
    });
    expect(network.calls.find((call) => call.method === 'PUT')?.body).toMatchObject({
      senderFilter: 'known_contacts',
    });
  });

  it('names what the last run filtered or left waiting, without addresses', async () => {
    const base = settings();
    open({
      'GET inbox/settings': json(
        settings({
          mailbox: base.mailbox ? { ...base.mailbox, senderFilter: 'known_contacts' } : null,
          status: { ...base.status, filteredLastRun: 2, deferredLastRun: 3 },
          filtered: [
            {
              senderDomain: 'werbung.billjack.example',
              subject: 'Ein Angebot, das niemand bestellt hat',
              receivedAt: '2027-03-05T09:30:00.000Z',
            },
          ],
        }),
      ),
    });
    expect(
      await screen.findByText(/2 E-Mails unbekannter Absender nicht übernommen/u),
    ).toBeInTheDocument();
    expect(screen.getByText(/3 E-Mails warten im Postfach/u)).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Herausgefilterte E-Mails' });
    expect(list).toHaveTextContent('werbung.billjack.example');
    expect(list).toHaveTextContent('Ein Angebot, das niemand bestellt hat');
  });
});
