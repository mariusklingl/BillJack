import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { createApi } from './calls.ts';
import { createClient } from './client.ts';
import { sessionQuery } from './session.ts';
import { apiFailure, json, scriptedFetch } from './testing.ts';

function apiWith(...replies: Parameters<typeof scriptedFetch>) {
  const network = scriptedFetch(...replies);
  return createApi(createClient({ baseUrl: 'https://billjack.example', fetch: network.fetch }));
}

describe('session query', () => {
  it('is null without a session (401) and not an error', async () => {
    const client = new QueryClient();
    const data = await client.fetchQuery(sessionQuery(apiWith(apiFailure(401, 'UNAUTHENTICATED'))));
    expect(data).toBeNull();
  });

  it('keeps other failures as errors', async () => {
    const client = new QueryClient();
    await expect(
      client.fetchQuery(sessionQuery(apiWith(apiFailure(500, 'INTERNAL')))),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
  });

  it('returns the session of the server', async () => {
    const client = new QueryClient();
    const data = await client.fetchQuery(
      sessionQuery(
        apiWith(
          json({
            user: {
              id: '0192d8a0-0000-7000-8000-000000000001',
              name: 'Jana Petersen',
              email: 'jana@nordlicht-webstudio.example',
              initials: 'JP',
              locale: 'de-DE',
              isInstanceAdmin: false,
              twoFactorEnabled: true,
            },
            workspaces: [],
          }),
        ),
      ),
    );
    expect(data?.user.initials).toBe('JP');
  });
});
