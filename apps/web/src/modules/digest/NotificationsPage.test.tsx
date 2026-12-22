// The page Profil › Benachrichtigungen with a scripted network. Answers have the shape of the
// contract (`digestSettingsSchema`, `digestProbeResponseSchema`); error answers are the ones the
// API tests prove (`DIGEST_MAIL_UNAVAILABLE` without details, `RATE_LIMITED` with
// `details.retryAfterSeconds`). Everything invented.
import type { DigestSettings } from '@billjack/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  ApiProvider,
  createApi,
  createClient,
  createQueryClient,
  type FetchLike,
} from '../../api/index.ts';
import { Toaster, TooltipProvider } from '../../ui/index.ts';
import { NotificationsPage, periodLabel } from './NotificationsPage.tsx';

type Call = { method: string; path: string; body: unknown };
type Handler = (call: Call) => Response;

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const failure = (status: number, code: string, details?: Record<string, unknown>): Response =>
  json(
    { error: { code, message: 'x', requestId: 'req-1', ...(details ? { details } : {}) } },
    status,
  );

const settings = (overrides: Partial<DigestSettings> = {}): DigestSettings => ({
  enabled: false,
  cadence: 'weekly',
  weekday: 1,
  withAmounts: false,
  sendEmpty: false,
  mailAvailable: true,
  lastRun: null,
  updatedAt: null,
  ...overrides,
});

function open(routes: Record<string, Handler | Response>) {
  const calls: Call[] = [];
  const fetchLike: FetchLike = (input, init) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    );
    const raw = init?.body;
    const call: Call = {
      method: (init?.method ?? 'GET').toUpperCase(),
      path: url.pathname.replace('/api/v1/digest/', ''),
      body: typeof raw === 'string' ? (JSON.parse(raw) as unknown) : undefined,
    };
    calls.push(call);
    const handler = routes[`${call.method} ${call.path}`];
    if (handler === undefined) return Promise.resolve(failure(404, 'NOT_FOUND'));
    return Promise.resolve(typeof handler === 'function' ? handler(call) : handler.clone());
  };
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: fetchLike }));
  const root = createRootRoute();
  const page = createRoute({
    getParentRoute: () => root,
    path: '/profile/notifications',
    component: NotificationsPage,
  });
  const router = createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({ initialEntries: ['/profile/notifications'] }),
  });
  render(
    <ApiProvider api={api} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <RouterProvider router={router} />
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ApiProvider>,
  );
  return { calls };
}

const heading = () => screen.findByRole('heading', { level: 1, name: 'Benachrichtigungen' });

describe('NotificationsPage (9.5)', () => {
  it('starts switched off with the defaults and says what the mail contains', async () => {
    open({ 'GET settings': json(settings()) });
    await heading();
    expect(await screen.findByRole('switch', { name: /Wochenbrief per E-Mail/ })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: /Mit Titeln der Einträge/ })).not.toBeChecked();
    expect(
      screen.getByRole('switch', { name: /Auch melden, wenn nichts zu tun ist/ }),
    ).not.toBeChecked();
    expect(screen.getByText(/Aus: Die Mail nennt nur Anzahlen und Fristen/)).toBeInTheDocument();
    expect(screen.getByText(/nur an deine Anmelde-Adresse/)).toBeInTheDocument();
  });

  it('saves the whole setting as it is on the screen', async () => {
    const { calls } = open({
      'GET settings': json(settings()),
      'PUT settings': json(
        settings({ enabled: true, withAmounts: true, updatedAt: '2027-03-05T09:31:00.000Z' }),
      ),
    });
    await userEvent.click(await screen.findByRole('switch', { name: /Wochenbrief per E-Mail/ }));
    await userEvent.click(screen.getByRole('switch', { name: /Mit Titeln der Einträge/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Einstellung gespeichert')).toBeInTheDocument();
    expect(calls.find((call) => call.method === 'PUT')?.body).toEqual({
      enabled: true,
      cadence: 'weekly',
      weekday: 1,
      withAmounts: true,
      sendEmpty: false,
    });
    expect(screen.getByRole('switch', { name: /Wochenbrief per E-Mail/ })).toBeChecked();
  });

  it('shows the weekday only for the weekly rhythm', async () => {
    open({
      'GET settings': json(
        settings({ cadence: 'monthly', enabled: true, updatedAt: '2027-03-01T08:00:00.000Z' }),
      ),
    });
    await screen.findByRole('switch', { name: /Wochenbrief per E-Mail/ });
    expect(screen.queryByText('Wochentag')).not.toBeInTheDocument();
    expect(screen.getByText('Rhythmus')).toBeInTheDocument();
  });

  it('cannot be switched on while the instance has no mail server – and says why', async () => {
    const { calls } = open({ 'GET settings': json(settings({ mailAvailable: false })) });
    expect(
      await screen.findByText('Auf diesem Server ist kein Mailversand eingerichtet'),
    ).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /Wochenbrief per E-Mail/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Probe-Mail an mich senden/ })).toBeDisabled();
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([]);
  });

  it('can still be switched off when the mail server has gone', async () => {
    open({
      'GET settings': json(
        settings({ mailAvailable: false, enabled: true, updatedAt: '2027-03-01T08:00:00.000Z' }),
      ),
    });
    expect(await screen.findByRole('switch', { name: /Wochenbrief per E-Mail/ })).toBeEnabled();
  });

  it('shows the answer of the server when it refuses to switch on', async () => {
    open({
      'GET settings': json(settings()),
      'PUT settings': failure(409, 'DIGEST_MAIL_UNAVAILABLE'),
    });
    await userEvent.click(await screen.findByRole('switch', { name: /Wochenbrief per E-Mail/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(
      await screen.findByText('Mailversand ist auf diesem Server nicht eingerichtet'),
    ).toBeInTheDocument();
  });

  it('asks for a probe mail, and says how long to wait when it was asked a moment ago', async () => {
    let asked = 0;
    const { calls } = open({
      'GET settings': json(settings()),
      'POST probe': () => {
        asked += 1;
        return asked === 1
          ? json({ queued: true })
          : failure(429, 'RATE_LIMITED', { retryAfterSeconds: 42 });
      },
    });
    await userEvent.click(await screen.findByRole('button', { name: /Probe-Mail an mich senden/ }));
    expect(await screen.findByText('Probe-Mail unterwegs')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Probe-Mail an mich senden/ }));
    expect(await screen.findByText('Bitte warte einen Moment')).toBeInTheDocument();
    expect(await screen.findByText(/in 42 Sekunden wieder/)).toBeInTheDocument();
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(2);
    // a probe changes nothing about the setting
    expect(calls.filter((call) => call.method === 'PUT')).toEqual([]);
  });

  it('shows the last brief, and a failed one as a warning', async () => {
    open({
      'GET settings': json(
        settings({
          enabled: true,
          updatedAt: '2027-03-01T08:00:00.000Z',
          lastRun: {
            period: '2027-W10',
            status: 'failed',
            failure: 'delivery_failed',
            ranAt: '2027-03-08T05:00:00.000Z',
          },
        }),
      ),
    });
    expect(
      await screen.findByText('Der letzte Wochenbrief konnte nicht gesendet werden'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Der Mailserver hat die Nachricht nicht angenommen/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Woche 10\/2027 – nicht gesendet am/)).toBeInTheDocument();
  });

  it('names a sent brief by its period', async () => {
    open({
      'GET settings': json(
        settings({
          enabled: true,
          cadence: 'monthly',
          updatedAt: '2027-03-01T08:00:00.000Z',
          lastRun: {
            period: '2027-06',
            status: 'sent',
            failure: null,
            ranAt: '2027-06-01T05:00:00.000Z',
          },
        }),
      ),
    });
    expect(await screen.findByText(/Monat 06\/2027 – gesendet am/)).toBeInTheDocument();
    expect(
      screen.queryByText('Der letzte Wochenbrief konnte nicht gesendet werden'),
    ).not.toBeInTheDocument();
  });

  it('offers a retry when the setting cannot be loaded', async () => {
    let calls = 0;
    open({
      'GET settings': () => {
        calls += 1;
        return calls === 1 ? failure(500, 'INTERNAL') : json(settings());
      },
    });
    expect(
      await screen.findByText('Die Einstellung konnte nicht geladen werden'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    await waitFor(() => {
      expect(screen.getByRole('switch', { name: /Wochenbrief per E-Mail/ })).toBeInTheDocument();
    });
  });
});

describe('periodLabel', () => {
  it('names a week and a month', () => {
    expect(periodLabel('2026-W53')).toBe('Woche 53/2026');
    expect(periodLabel('2027-06')).toBe('Monat 06/2027');
  });
});
