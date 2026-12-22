// "Back to where I was" after the sign-in. The target comes from the address bar, so it is
// untrusted: only a path of this app is accepted (no open redirect), everything else becomes `/`.

const FALLBACK = '/';
const BASE = 'http://billjack.invalid';
// Pages that must never be a target: they would loop or leak the flow.
const NEVER = ['/sign-in', '/two-factor', '/forgot-password', '/reset-password', '/setup'];

export function safeRedirect(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2000) return FALLBACK;
  // Must be a plain path: one leading slash, no scheme, no network-path ("//host"), no backslash
  // (browsers treat "/\host" like "//host"), no control characters or spaces.
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return FALLBACK;
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x20 || code === 0x7f) return FALLBACK;
  }
  let url: URL;
  try {
    url = new URL(value, BASE);
  } catch {
    return FALLBACK;
  }
  if (url.origin !== BASE) return FALLBACK;
  if (NEVER.some((page) => url.pathname === page || url.pathname.startsWith(`${page}/`))) {
    return FALLBACK;
  }
  // Normalizing can produce what was refused above: "/..//host" becomes "//host". The result is
  // held to the same rule as the input.
  if (url.pathname.startsWith('//') || url.pathname.includes('\\')) return FALLBACK;
  return `${url.pathname}${url.search}`;
}

/** The path a person is on, as `redirect` for the sign-in. Never includes the fragment. */
export function currentPathForRedirect(location: { pathname: string; searchStr?: string }): string {
  return safeRedirect(`${location.pathname}${location.searchStr ?? ''}`);
}
