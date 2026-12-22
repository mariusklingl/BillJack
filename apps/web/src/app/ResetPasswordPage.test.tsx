import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiProvider, createApi, createClient, createQueryClient } from '../api/index.ts';
import { apiFailure, json, scriptedFetch } from '../api/testing.ts';
import { forgetFragmentToken } from './fragment-token.ts';
import { ResetPasswordPage } from './pages/PasswordPages.tsx';

afterEach(() => {
  forgetFragmentToken();
});

async function renderReset(...replies: Parameters<typeof scriptedFetch>) {
  const network = scriptedFetch(...replies);
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: network.fetch }));
  const root = createRootRoute();
  const route = createRoute({
    getParentRoute: () => root,
    path: '/reset-password',
    component: ResetPasswordPage,
  });
  const signIn = createRoute({
    getParentRoute: () => root,
    path: '/sign-in',
    component: () => null,
  });
  const forgot = createRoute({
    getParentRoute: () => root,
    path: '/forgot-password',
    component: () => null,
  });
  const index = createRoute({ getParentRoute: () => root, path: '/', component: () => null });
  const router = createRouter({
    routeTree: root.addChildren([route, signIn, forgot, index]),
    history: createMemoryHistory({ initialEntries: ['/reset-password'] }),
  });
  render(
    <ApiProvider api={api} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ApiProvider>,
  );
  await screen.findByRole('main');
  return network;
}

const TOKEN = 'abc123DEF456ghi789';

describe('ResetPasswordPage', () => {
  it('sends the token of the fragment in the body (never in the URL) and confirms', async () => {
    window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`);
    const network = await renderReset(json({ status: 'done' }));
    const user = userEvent.setup();
    await user.type(
      screen.getByLabelText('Neues Passwort', { selector: 'input' }),
      'ein erfundener langer Satz',
    );
    await user.type(screen.getByLabelText('Passwort wiederholen'), 'ein erfundener langer Satz');
    await user.click(screen.getByRole('button', { name: /Passwort speichern/ }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Passwort geändert' }),
    ).toBeInTheDocument();
    const [call] = network.calls;
    expect(call?.url).not.toContain(TOKEN);
    expect(call?.url).not.toContain('token=');
    expect(call?.body).toEqual({
      token: TOKEN,
      newPassword: 'ein erfundener langer Satz',
    });
    expect(window.location.href).not.toContain(TOKEN);
  });

  it('shows "Link abgelaufen" when the API refuses the token', async () => {
    window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`);
    await renderReset(apiFailure(400, 'RESET_TOKEN_INVALID'));
    const user = userEvent.setup();
    await user.type(
      screen.getByLabelText('Neues Passwort', { selector: 'input' }),
      'ein erfundener langer Satz',
    );
    await user.type(screen.getByLabelText('Passwort wiederholen'), 'ein erfundener langer Satz');
    await user.click(screen.getByRole('button', { name: /Passwort speichern/ }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Link abgelaufen' }),
    ).toBeInTheDocument();
  });

  it('says so at once when there is no token', async () => {
    window.history.replaceState(null, '', '/reset-password');
    await renderReset();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Link abgelaufen' }),
    ).toBeInTheDocument();
  });

  it('refuses a repeat that differs from the new password before any call', async () => {
    window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`);
    const network = await renderReset();
    const user = userEvent.setup();
    await user.type(
      screen.getByLabelText('Neues Passwort', { selector: 'input' }),
      'ein erfundener langer Satz',
    );
    await user.type(screen.getByLabelText('Passwort wiederholen'), 'etwas ganz anderes hier');
    await user.click(screen.getByRole('button', { name: /Passwort speichern/ }));
    expect(await screen.findByText(/nicht gleich/)).toBeInTheDocument();
    expect(network.calls).toHaveLength(0);
  });
});
