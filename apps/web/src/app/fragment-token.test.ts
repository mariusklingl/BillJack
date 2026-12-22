import { afterEach, describe, expect, it } from 'vitest';
import { forgetFragmentToken, takeBareFragmentToken, takeFragmentToken } from './fragment-token.ts';

const TOKEN = 'abc123DEF456ghi789';

afterEach(() => {
  forgetFragmentToken();
  window.history.replaceState(null, '', '/');
});

describe('fragment tokens', () => {
  it('reads #token=… once and removes it from the address bar', () => {
    window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`);
    expect(takeFragmentToken('reset-password')).toBe(TOKEN);
    expect(window.location.hash).toBe('');
    expect(window.location.href).not.toContain(TOKEN);
    // a second render (StrictMode) still gets it – from memory, not from the URL
    expect(takeFragmentToken('reset-password')).toBe(TOKEN);
  });

  it('reads the bare fragment of an invitation link and removes it', () => {
    window.history.replaceState(null, '', `/invitation#${TOKEN}`);
    expect(takeBareFragmentToken('invitation')).toBe(TOKEN);
    expect(window.location.href).not.toContain(TOKEN);
  });

  it('never ends up in a query string, storage or the history state', () => {
    window.history.replaceState(null, '', `/reset-password?x=1#token=${TOKEN}`);
    takeFragmentToken('reset-password');
    expect(window.location.search).toBe('?x=1');
    expect(JSON.stringify(window.history.state)).not.toContain(TOKEN);
    expect(JSON.stringify({ ...window.localStorage, ...window.sessionStorage })).not.toContain(
      TOKEN,
    );
  });

  it('refuses values that are not token-shaped', () => {
    window.history.replaceState(null, '', '/reset-password#token=<script>alert(1)</script>');
    expect(takeFragmentToken('reset-password')).toBeNull();
    expect(window.location.hash).toBe('');
  });

  it('forgets the token on request; a fresh visit without fragment has none', () => {
    window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`);
    takeFragmentToken('reset-password');
    forgetFragmentToken();
    expect(takeFragmentToken('reset-password')).toBeNull();
  });

  it('takes the token of a second link opened in the same tab, not the one from memory', () => {
    window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`);
    takeFragmentToken('reset-password');
    window.history.replaceState(null, '', '/reset-password#token=zyx987WVU654tsr321');
    expect(takeFragmentToken('reset-password')).toBe('zyx987WVU654tsr321');
    expect(window.location.hash).toBe('');
    window.history.replaceState(null, '', '/invitation#qrs111TUV222wxy333');
    takeBareFragmentToken('invitation');
    window.history.replaceState(null, '', '/invitation#not a token');
    expect(takeBareFragmentToken('invitation')).toBeNull();
  });
});
