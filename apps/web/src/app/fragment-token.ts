// Tokens of links in e-mails (invitation, password reset) live in the URL fragment: a fragment is
// never sent to a server, never appears in a referrer and is not logged by proxies. This module
// reads the token once, removes it from the address bar (and the history entry) and keeps it only
// in memory – never in storage, never in a query, never in a log or error message.

type Held = { readonly page: string; token: string | null };

let held: Held | null = null;

/**
 * Returns the token of `#token=…` for this page and strips the fragment from the address.
 * Calling it again (React StrictMode renders twice, the user may rerender) returns the same token
 * from memory; a reload does not – the fragment is gone, the person asks for a new link.
 */
export function takeFragmentToken(page: string, location = window.location): string | null {
  // A link opened in the same tab carries a new token: the address always wins over memory.
  if (held && held.page === page && location.hash === '') return held.token;
  const raw = location.hash.startsWith('#') ? location.hash.slice(1) : location.hash;
  const token = new URLSearchParams(raw).get('token');
  // A token-shaped value only: no spaces, no markup, a sane length.
  const valid = token !== null && /^[A-Za-z0-9._~-]{8,512}$/.test(token) ? token : null;
  if (location.hash !== '') {
    window.history.replaceState(window.history.state, '', `${location.pathname}${location.search}`);
  }
  held = { page, token: valid };
  return valid;
}

/** The invitation link has the bare token as fragment: `/invitation#<token>`. */
export function takeBareFragmentToken(page: string, location = window.location): string | null {
  // A link opened in the same tab carries a new token: the address always wins over memory.
  if (held && held.page === page && location.hash === '') return held.token;
  const raw = location.hash.startsWith('#') ? location.hash.slice(1) : location.hash;
  const valid = /^[A-Za-z0-9._~-]{8,512}$/.test(raw) ? raw : null;
  if (location.hash !== '') {
    window.history.replaceState(window.history.state, '', `${location.pathname}${location.search}`);
  }
  held = { page, token: valid };
  return valid;
}

/** Forget the token (after use, or when the page is left for good). */
export function forgetFragmentToken(): void {
  if (held) held.token = null;
  held = null;
}
