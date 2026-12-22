// The AI settings page with a scripted network. Answers have the shape of the contract
// (`aiSettingsSchema`, `aiConnectionTestResponseSchema`); error answers are the ones the API tests
// prove (AI_BASE_URL_REJECTED with `details.failure`). Everything invented.
import type { AiSettings } from '@billjack/contracts';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiFailure, json, pageHeading, renderSettingsPage, type Routes } from '../testing.tsx';
import { AiSettingsPage } from './AiSettingsPage.tsx';

const KEY = 'sk-test-Erfunden-Schluessel-2027-QX7w';

const settings = (overrides: Partial<AiSettings> = {}): AiSettings => ({
  provider: 'anthropic',
  model: 'claude-opus-5-5',
  baseUrl: null,
  hasKey: false,
  keyLast4: null,
  enabledCapabilities: [],
  consentGivenAt: null,
  monthlyCallLimit: 200,
  usage: { month: '2027-03', calls: 3 },
  verifiedAt: null,
  updatedAt: null,
  ...overrides,
});

const withKey = (overrides: Partial<AiSettings> = {}) =>
  settings({ hasKey: true, keyLast4: 'QX7w', updatedAt: '2027-03-05T09:30:00.000Z', ...overrides });

const open = (routes: Routes) =>
  renderSettingsPage(AiSettingsPage, { path: '/settings/ai', routes });

describe('AiSettingsPage', () => {
  it('stores the key once and shows only its last four characters', async () => {
    const { network } = open({
      'GET ai/settings': json(settings()),
      'PUT ai/settings/key': json(withKey()),
    });
    await pageHeading('KI-Belegerkennung');
    expect(await screen.findByText('Noch kein Schlüssel hinterlegt')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/^API-Schlüssel/), KEY);
    await userEvent.click(screen.getByRole('button', { name: /Schlüssel speichern/ }));
    expect(await screen.findByText('Schlüssel gespeichert')).toBeInTheDocument();
    expect(network.calls.find((call) => call.method === 'PUT')?.body).toEqual({ apiKey: KEY });
    await waitFor(() => {
      expect(screen.getByLabelText(/^API-Schlüssel/)).toHaveValue('');
    });
    expect(
      screen.getByText('Hinterlegt: endet auf QX7w. Ein neuer Schlüssel ersetzt ihn.'),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(KEY);
  });

  it('refuses a malformed key without sending it', async () => {
    const { network } = open({ 'GET ai/settings': json(settings()) });
    await userEvent.type(await screen.findByLabelText(/^API-Schlüssel/), 'mit leerzeichen');
    await userEvent.click(screen.getByRole('button', { name: /Schlüssel speichern/ }));
    expect(
      await screen.findByText('Ein Schlüssel hat mindestens 8 Zeichen und keine Leerzeichen.'),
    ).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'PUT')).toBe(false);
  });

  it('switching on asks for the agreement and says what is sent', async () => {
    const { network } = open({
      'GET ai/settings': json(withKey()),
      'PUT ai/settings': json(
        withKey({
          enabledCapabilities: ['receipt_extraction'],
          consentGivenAt: '2027-03-05T09:31:00.000Z',
        }),
      ),
    });
    await userEvent.click(await screen.findByRole('switch', { name: /Belege mit KI lesen/ }));
    await userEvent.click(screen.getByRole('button', { name: /^Speichern/ }));
    expect(await screen.findByText('Daten an den KI-Anbieter senden?')).toBeInTheDocument();
    expect(
      screen.getByText('die Datei des Belegs (PDF oder Foto) und seine Richtung,'),
    ).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'PUT')).toBe(false);

    await userEvent.click(screen.getByRole('button', { name: /Zustimmen und speichern/ }));
    expect(await screen.findByText('KI-Einstellungen gespeichert')).toBeInTheDocument();
    expect(network.calls.find((call) => call.method === 'PUT')?.body).toEqual({
      model: 'claude-opus-5-5',
      baseUrl: null,
      enabledCapabilities: ['receipt_extraction'],
      monthlyCallLimit: 200,
      acceptDataTransfer: true,
    });
  });

  it('saves without asking again once agreed; keeps capabilities this page does not show', async () => {
    const agreed = withKey({
      enabledCapabilities: ['receipt_extraction', 'text_draft'],
      consentGivenAt: '2027-03-05T09:31:00.000Z',
    });
    const { network } = open({
      'GET ai/settings': json(agreed),
      'PUT ai/settings': json({ ...agreed, model: 'claude-haiku-5-5', monthlyCallLimit: 50 }),
    });
    expect(
      await screen.findByText('Diesen Monat: 3 von 200 Aufrufen', { exact: false }),
    ).toBeInTheDocument();
    const limit = screen.getByLabelText(/^Aufrufe pro Monat/);
    await userEvent.clear(limit);
    await userEvent.type(limit, '50');
    await userEvent.click(screen.getByRole('button', { name: /^Speichern/ }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'PUT')).toBe(true);
    });
    expect(screen.queryByText('Daten an den KI-Anbieter senden?')).not.toBeInTheDocument();
    expect(network.calls.find((call) => call.method === 'PUT')?.body).toEqual({
      model: 'claude-opus-5-5',
      baseUrl: null,
      enabledCapabilities: ['text_draft', 'receipt_extraction'],
      monthlyCallLimit: 50,
      acceptDataTransfer: false,
    });
  });

  it('puts a refused address at its field, in German', async () => {
    open({
      'GET ai/settings': json(withKey()),
      'PUT ai/settings': apiFailure(422, 'AI_BASE_URL_REJECTED', { failure: 'host_not_allowed' }),
    });
    await userEvent.type(
      await screen.findByLabelText(/^Eigene Adresse/),
      'https://intern.billjack.example/v1',
    );
    await userEvent.click(screen.getByRole('button', { name: /^Speichern/ }));
    expect(
      await screen.findByText(
        'Diese Adresse lässt sich nicht nutzen: Die Adresse zeigt auf ein internes Netz und ist gesperrt.',
      ),
    ).toBeInTheDocument();
  });

  it('checks the address and the limit before sending', async () => {
    const { network } = open({ 'GET ai/settings': json(withKey()) });
    await userEvent.type(
      await screen.findByLabelText(/^Eigene Adresse/),
      'http://gateway.billjack.example',
    );
    const limit = screen.getByLabelText(/^Aufrufe pro Monat/);
    await userEvent.clear(limit);
    await userEvent.type(limit, '-3');
    await userEvent.click(screen.getByRole('button', { name: /^Speichern/ }));
    expect(
      await screen.findByText('Gib eine https-Adresse ohne Zugangsdaten ein.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Gib eine ganze Zahl zwischen 0 und 100.000 ein.')).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'PUT')).toBe(false);
  });

  it('tests the connection and names a failure in German', async () => {
    open({
      'GET ai/settings': json(withKey()),
      'POST ai/settings/test': json({ ok: false, failure: 'auth_failed', settings: withKey() }),
    });
    await userEvent.click(await screen.findByRole('button', { name: /Verbindung testen/ }));
    expect(await screen.findByText('Die Verbindung hat nicht geklappt')).toBeInTheDocument();
    expect(screen.getByText('Der Anbieter hat den Schlüssel abgelehnt.')).toBeInTheDocument();
  });

  it('removes the key', async () => {
    const { network } = open({
      'GET ai/settings': json(withKey({ verifiedAt: '2027-03-05T09:32:00.000Z' })),
      'DELETE ai/settings/key': json(settings()),
    });
    expect(await screen.findByText(/^Verbindung geprüft/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Schlüssel entfernen/ }));
    expect(await screen.findByText('Schlüssel entfernt')).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'DELETE')).toBe(true);
    expect(await screen.findByText('Noch kein Schlüssel hinterlegt')).toBeInTheDocument();
  });
});
