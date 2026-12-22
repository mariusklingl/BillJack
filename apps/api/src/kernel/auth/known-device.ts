// Known devices (docs/security.md §2: strangers must not be able to lock the owner out).
//
// The account brake of the password step (login-throttle.ts) is keyed by the address typed, so
// anyone who knows the address can keep it on. A browser that completed a sign-in of an account
// (password AND second factor) gets a signed cookie for that account; when it signs in again, its
// failures are counted under its own device key instead of the account key, and the account key
// does not stop it. Strangers have no such cookie and cannot make one (keyed with AUTH_SECRET), so
// they can fill the account counter but never keep the owner's devices out.
//
// The check is pure computation, the same for existing and unknown accounts – it reveals nothing
// about an account. The cookie carries no secret of the account: a stolen one only exchanges the
// account brake for its own device brake; password and second factor are still needed.
//
// A browser keeps up to MAX_ENTRIES accounts: `<deviceId>.<mac>` joined by `~`.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import type { AppEnv } from '../contract.ts';
import { cookiePrefix } from './better-auth.ts';
import type { Identity } from './identity.ts';
import { deviceKey, type ThrottleKey } from './login-throttle.ts';

/** A device stays known this long after its last completed sign-in. */
export const KNOWN_DEVICE_MAX_AGE_SECONDS = 180 * 24 * 60 * 60;
const MAX_ENTRIES = 5;
const ENTRY = /^([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/;

export function knownDeviceCookieName(production: boolean): string {
  return `${cookiePrefix(production)}.known_device`;
}

function macKey(secret: string): Buffer {
  return createHmac('sha256', secret).update('billjack.known-device.v1').digest();
}

function macOf(key: Buffer, deviceId: string, accountKey: ThrottleKey): Buffer {
  return createHmac('sha256', key).update(`${deviceId}:${accountKey.key}`, 'utf8').digest();
}

interface Entry {
  readonly deviceId: string;
  readonly mac: string;
}

function entriesOf(c: Context<AppEnv>, identity: Identity): Entry[] {
  const raw = getCookie(c, knownDeviceCookieName(identity.settings.production));
  if (!raw || raw.length > 400) return [];
  const entries: Entry[] = [];
  for (const part of raw.split('~').slice(0, MAX_ENTRIES)) {
    const match = ENTRY.exec(part);
    if (match?.[1] && match[2]) entries.push({ deviceId: match[1], mac: match[2] });
  }
  return entries;
}

function deviceIdFor(
  entries: readonly Entry[],
  key: Buffer,
  accountKey: ThrottleKey,
): string | null {
  for (const entry of entries) {
    const expected = macOf(key, entry.deviceId, accountKey);
    const given = Buffer.from(entry.mac, 'base64url');
    if (given.length === expected.length && timingSafeEqual(given, expected)) return entry.deviceId;
  }
  return null;
}

/**
 * The device key of this browser for the account typed, or null when the browser has not
 * completed a sign-in of this account (or its cookie is not ours).
 */
export function knownDeviceKey(
  c: Context<AppEnv>,
  identity: Identity,
  accountKey: ThrottleKey,
): ThrottleKey | null {
  const deviceId = deviceIdFor(
    entriesOf(c, identity),
    macKey(identity.settings.secret),
    accountKey,
  );
  return deviceId === null ? null : deviceKey(deviceId);
}

/** After a completed sign-in: this browser is a known device of the account (again). */
export function rememberDevice(
  c: Context<AppEnv>,
  identity: Identity,
  accountKey: ThrottleKey,
): void {
  const key = macKey(identity.settings.secret);
  const entries = entriesOf(c, identity);
  const deviceId = deviceIdFor(entries, key, accountKey) ?? randomBytes(16).toString('base64url');
  const own = `${deviceId}.${macOf(key, deviceId, accountKey).toString('base64url')}`;
  const others = entries
    .filter((entry) => entry.deviceId !== deviceId)
    .map((entry) => `${entry.deviceId}.${entry.mac}`);
  setCookie(
    c,
    knownDeviceCookieName(identity.settings.production),
    [own, ...others].slice(0, MAX_ENTRIES).join('~'),
    {
      httpOnly: true,
      secure: identity.settings.production,
      sameSite: 'Strict',
      path: '/',
      maxAge: KNOWN_DEVICE_MAX_AGE_SECONDS,
    },
  );
}
