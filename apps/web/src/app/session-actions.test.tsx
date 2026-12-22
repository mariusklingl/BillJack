import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { SessionResponse } from '@billjack/contracts';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  ApiProvider,
  createApi,
  createClient,
  createQueryClient,
  SESSION_KEY,
} from '../api/index.ts';
import { apiFailure, json, noContent, scriptedFetch } from '../api/testing.ts';
import { authMemory } from './auth-memory.ts';
import { useSessionActions } from './session-actions.ts';

const navigate = vi.fn(() => Promise.resolve());
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));

const user = {
  id: '0190a000-0000-7000-8000-000000000001',
  name: 'Jana Petersen',
  email: 'jana@billjack.example',
  initials: 'JP',
  locale: 'de',
  isInstanceAdmin: true,
  twoFactorEnabled: true,
};
const second = {
  id: '0190a000-0000-7000-8000-000000000012',
  name: 'Zweiter Bereich',
  role: 'member',
} as const;
const first = {
  id: '0190a000-0000-7000-8000-000000000011',
  name: 'Nordlicht Webstudio',
  role: 'owner',
} as const;
const switched: SessionResponse = { user, activeWorkspace: second, workspaces: [first, second] };

function setup(...replies: Parameters<typeof scriptedFetch>) {
  const network = scriptedFetch(...replies);
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: network.fetch }));
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ApiProvider api={api} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </ApiProvider>
  );
  return { ...renderHook(() => useSessionActions(), { wrapper }), queryClient, network };
}

describe('session actions', () => {
  it('switching the workspace replaces the session, drops all other cached data and goes to the start page', async () => {
    const { result, queryClient } = setup(json(switched));
    queryClient.setQueryData(['invoices'], [{ id: 'old' }]);
    await result.current.switchWorkspace('0190a000-0000-7000-8000-000000000012', 'Zweiter Bereich');
    expect(queryClient.getQueryData(SESSION_KEY)).toEqual(switched);
    expect(queryClient.getQueryData(['invoices'])).toBeUndefined();
    expect(navigate).toHaveBeenCalledWith({ to: '/' });
  });

  it('signing out forgets cache and memory and shows the sign-in page', async () => {
    const { result, queryClient } = setup(noContent());
    queryClient.setQueryData(SESSION_KEY, switched);
    queryClient.setQueryData(['invoices'], [1]);
    authMemory.rememberEmail('jana@billjack.example');
    await result.current.signOut();
    expect(queryClient.getQueryData(SESSION_KEY)).toBeNull();
    expect(queryClient.getQueryData(['invoices'])).toBeUndefined();
    expect(authMemory.email()).toBeNull();
    expect(navigate).toHaveBeenCalledWith({ to: '/sign-in' });
  });

  it('a failed sign-out keeps the session and does not navigate', async () => {
    navigate.mockClear();
    const { result, queryClient } = setup(apiFailure(500, 'INTERNAL'));
    queryClient.setQueryData(SESSION_KEY, switched);
    await result.current.signOut();
    expect(queryClient.getQueryData(SESSION_KEY)).toEqual(switched);
    expect(navigate).not.toHaveBeenCalled();
  });
});
