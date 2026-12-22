import type { ApiToken, Webhook, WebhookDelivery } from '@billjack/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  apiFailure,
  json,
  noContent,
  pageHeading,
  renderSettingsPage,
  type Routes,
} from '../testing.tsx';
import { ApiAccessPage, mcpConfig } from './ApiAccessPage.tsx';

const SECRET = `bj_${'A'.repeat(43)}`;
const HOOK_SECRET = `whsec_${'B'.repeat(43)}`;

const token = (overrides: Partial<ApiToken> = {}): ApiToken => ({
  id: '0190a000-0000-7000-8000-000000000901',
  name: 'Buchhaltungs-Skript',
  prefix: 'bj_AAAAAAAA',
  scopes: ['read'],
  status: 'active',
  expiresAt: '2027-06-03T09:30:00.000Z',
  lastUsedAt: null,
  revokedAt: null,
  createdAt: '2027-03-05T09:30:00.000Z',
  owner: { userId: '0190a000-0000-7000-8000-000000000001', name: 'Jana Petersen' },
  isOwn: true,
  ...overrides,
});

const webhook = (overrides: Partial<Webhook> = {}): Webhook => ({
  id: '0190a000-0000-7000-8000-000000000951',
  url: 'https://hooks.billjack.example/eingang',
  description: 'Buchhaltung',
  events: ['invoice.paid'],
  status: 'active',
  pausedReason: null,
  pausedAt: null,
  consecutiveFailures: 0,
  lastDeliveryAt: null,
  lastSuccessAt: null,
  createdAt: '2027-03-05T09:30:00.000Z',
  ...overrides,
});

const delivery: WebhookDelivery = {
  id: '0190a000-0000-7000-8000-000000000961',
  webhookId: '0190a000-0000-7000-8000-000000000951',
  eventId: '0190a000-0000-7000-8000-000000000971',
  eventType: 'invoice.paid',
  status: 'failed',
  attempts: 6,
  responseStatus: 500,
  failureKind: 'http_status',
  nextAttemptAt: null,
  lastAttemptAt: '2027-03-05T10:00:00.000Z',
  deliveredAt: null,
  createdAt: '2027-03-05T09:30:00.000Z',
};

const base = (overrides: Routes = {}): Routes => ({
  'GET api-access/tokens': json({ items: [token()] }),
  'GET api-access/webhooks': json({ items: [] }),
  ...overrides,
});

const open = (routes: Routes, role: 'owner' | 'member' = 'owner') =>
  renderSettingsPage(ApiAccessPage, { path: '/settings/api', role, routes });

describe('ApiAccessPage – tokens', () => {
  it('lists tokens and shows a new token exactly once', async () => {
    const created = token({
      id: '0190a000-0000-7000-8000-000000000902',
      name: 'Claude',
      scopes: ['read', 'draft'],
      expiresAt: '2027-04-04T09:30:00.000Z',
    });
    const { network } = open(
      base({ 'POST api-access/tokens': json({ token: created, secret: SECRET }, 201) }),
    );
    await pageHeading('API und Integrationen');
    // The owner column appears once the role is known.
    await screen.findByText('Jana Petersen');
    expect(screen.getByText('Buchhaltungs-Skript')).toBeInTheDocument();
    expect(screen.getByText('bj_AAAAAAAA…')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Token erstellen' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Claude');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /Entwürfe/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erstellen' }));

    expect(await screen.findByText(SECRET)).toBeInTheDocument();
    const post = network.calls.find((call) => call.method === 'POST');
    expect(post?.body).toEqual({ name: 'Claude', scopes: ['read', 'draft'], expiresInDays: 90 });

    await userEvent.click(screen.getByRole('button', { name: 'Fertig' }));
    await waitFor(() => {
      expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
    });
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it('says which rights the role does not allow', async () => {
    open(
      base({
        'POST api-access/tokens': apiFailure(422, 'API_TOKEN_SCOPE_NOT_ALLOWED', {
          scopes: ['draft', 'bank'],
        }),
      }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Token erstellen' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Prüfer');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erstellen' }));
    expect(
      await within(dialog).findByText('Deine Rolle erlaubt diese Rechte nicht: Entwürfe, Bank.'),
    ).toBeInTheDocument();
  });

  it('needs a name and at least one right before sending', async () => {
    const { network } = open(base());
    await userEvent.click(await screen.findByRole('button', { name: 'Token erstellen' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /Lesen/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erstellen' }));
    expect(within(dialog).getByText('Gib einen Namen ein.')).toBeInTheDocument();
    expect(within(dialog).getByText('Wähle mindestens ein Recht.')).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('revokes a token after confirmation', async () => {
    const { network } = open(
      base({
        'POST api-access/tokens/0190a000-0000-7000-8000-000000000901/revoke': json(
          token({ status: 'revoked', revokedAt: '2027-03-05T09:30:00.000Z' }),
        ),
      }),
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Token Buchhaltungs-Skript widerrufen' }),
    );
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Widerrufen' }));
    expect(await screen.findByText('Token widerrufen')).toBeInTheDocument();
    expect(network.calls.some((call) => call.url.endsWith('/revoke'))).toBe(true);
  });
});

describe('ApiAccessPage – webhooks', () => {
  it('shows a webhook paused after failures with its protocol', async () => {
    open(
      base({
        'GET api-access/webhooks': json({
          items: [
            webhook({
              status: 'paused',
              pausedReason: 'failures',
              pausedAt: '2027-03-05T10:00:00.000Z',
              consecutiveFailures: 20,
            }),
          ],
        }),
        'GET api-access/webhooks/0190a000-0000-7000-8000-000000000951/deliveries': json({
          items: [delivery],
        }),
      }),
    );
    expect(await screen.findByText('Ein Webhook ist pausiert')).toBeInTheDocument();
    expect(screen.getByText('Pausiert nach 20 Fehlversuchen')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Aktionen für hooks.billjack.example' }),
    );
    expect(await screen.findByRole('menuitem', { name: 'Fortsetzen' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Protokoll' }));
    expect(await screen.findByText('Antwort 500')).toBeInTheDocument();
    expect(screen.getByText('Fehlgeschlagen')).toBeInTheDocument();
  });

  it('creates a webhook: a refused target at the field, then the secret once', async () => {
    let attempt = 0;
    const { network } = open(
      base({
        'POST api-access/webhooks': () => {
          attempt += 1;
          return attempt === 1
            ? apiFailure(422, 'WEBHOOK_TARGET_REJECTED', { reason: 'private_address' })
            : json({ webhook: webhook(), secret: HOOK_SECRET }, 201);
        },
      }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Webhook anlegen' }));
    const dialog = await screen.findByRole('dialog');
    const url = within(dialog).getByLabelText(/^Ziel-Adresse/);
    await userEvent.clear(url);
    await userEvent.type(url, 'https://intern.billjack.example/eingang');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'invoice.paid' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Webhook anlegen' }));
    expect(
      await within(dialog).findByText(
        'Diese Adresse zeigt ins interne Netz. Nur öffentliche Adressen sind erlaubt.',
      ),
    ).toBeInTheDocument();

    await userEvent.clear(url);
    await userEvent.type(url, 'https://hooks.billjack.example/eingang');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Webhook anlegen' }));
    expect(await screen.findByText(HOOK_SECRET)).toBeInTheDocument();
    const posts = network.calls.filter((call) => call.method === 'POST');
    expect(posts.at(-1)?.body).toEqual({
      url: 'https://hooks.billjack.example/eingang',
      description: null,
      events: ['invoice.paid'],
    });
  });

  it('deletes a webhook after confirmation', async () => {
    const { network } = open(
      base({
        'GET api-access/webhooks': json({ items: [webhook()] }),
        'DELETE api-access/webhooks/0190a000-0000-7000-8000-000000000951': noContent(),
      }),
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Aktionen für hooks.billjack.example' }),
    );
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Löschen …' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Löschen' }));
    expect(await screen.findByText('Webhook gelöscht')).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'DELETE')).toBe(true);
  });

  it('is not shown to members', async () => {
    const { network } = open(base(), 'member');
    await waitFor(() => {
      expect(screen.getByText('Buchhaltungs-Skript')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Webhook anlegen' })).not.toBeInTheDocument();
    expect(network.calls.some((call) => call.url.includes('webhooks'))).toBe(false);
  });
});

describe('ApiAccessPage – MCP', () => {
  it('shows a copyable configuration for this instance with a placeholder token', async () => {
    open(base());
    await pageHeading('API und Integrationen');
    const config = mcpConfig(window.location.origin);
    expect(config).toContain(`${window.location.origin}/api/v1/mcp`);
    expect(config).toContain('Bearer DEIN_TOKEN');
    expect(
      screen.getByText(
        (_, element) => element?.tagName === 'PRE' && element.textContent === config,
      ),
    ).toBeInTheDocument();
  });
});
