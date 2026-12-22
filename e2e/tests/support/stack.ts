// Helpers for the end-to-end tests that reach behind the browser: the API as a browser-like client
// and codes that an authenticator app would show.
import { request, type APIRequestContext } from '@playwright/test';
import { API_URL, WEB_URL } from '../../playwright.config.ts';
import { totp } from './totp.ts';

/** Invented data of the test instance. */
export const OWNER = {
  name: 'Jana Petersen',
  email: 'jana@nordlicht-webstudio.example',
  password: 'erfundenes E2E-Passwort 1',
  workspaceName: 'Nordlicht Webstudio',
};

export const api = (): Promise<APIRequestContext> =>
  request.newContext({ baseURL: API_URL, extraHTTPHeaders: { Origin: WEB_URL } });

/** The key of a `otpauth://` URI. */
export function secretOf(totpUri: string): string {
  return new URL(totpUri).searchParams.get('secret') ?? '';
}

const lastStep = new Map<string, number>();

/**
 * A code the server has not seen yet: a code is accepted once, so a second use in the same
 * 30-second step waits for the next step (an authenticator app shows a new code every 30 s).
 */
export async function freshCode(secret: string): Promise<string> {
  const step = () => Math.floor(Date.now() / 30_000);
  while ((lastStep.get(secret) ?? -1) >= step()) {
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  lastStep.set(secret, step());
  return totp(secret);
}

/** The API as the signed-in owner (password and a recovery code) – to prepare data. */
export async function signedInApi(
  recoveryCode: string,
  password = OWNER.password,
): Promise<APIRequestContext> {
  const client = await api();
  const first = await client.post('/api/v1/auth/sign-in', {
    data: { email: OWNER.email, password },
  });
  if (first.status() !== 200) throw new Error(`sign-in failed: ${String(first.status())}`);
  const code = await client.post('/api/v1/auth/sign-in/recovery-code', {
    data: { code: recoveryCode },
  });
  if (code.status() !== 200) throw new Error(`recovery code failed: ${String(code.status())}`);
  return client;
}

export async function inviteByApi(
  client: APIRequestContext,
  secret: string,
  email: string,
  role: 'member' | 'readonly',
  password = OWNER.password,
): Promise<string> {
  let reply = await client.post('/api/v1/workspace/invitations', { data: { email, role } });
  if (reply.status() === 401) {
    const reauth = await client.post('/api/v1/session/reauth', {
      data: { password, code: await freshCode(secret) },
    });
    if (reauth.status() !== 204) throw new Error(`reauth failed: ${String(reauth.status())}`);
    reply = await client.post('/api/v1/workspace/invitations', { data: { email, role } });
  }
  if (reply.status() >= 300) throw new Error(`invite failed: ${String(reply.status())}`);
  return ((await reply.json()) as { acceptUrl: string }).acceptUrl;
}
