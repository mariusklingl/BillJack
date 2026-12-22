import { describe, expect, it } from 'vitest';
import { currentPathForRedirect, safeRedirect } from './safe-redirect.ts';

describe('safeRedirect (R: redirect only to own paths)', () => {
  it('keeps own paths with their query', () => {
    expect(safeRedirect('/account')).toBe('/account');
    expect(safeRedirect('/invoices?status=open')).toBe('/invoices?status=open');
  });

  it.each([
    'https://evil.example/',
    'http://evil.example',
    '//evil.example',
    '/\\evil.example',
    '\\\\evil.example',
    'javascript:alert(1)',
    'evil.example',
    '/ //evil.example',
    '/\t/evil.example',
    '',
    '/sign-in',
    '/sign-in/code',
    '/reset-password',
  ])('rejects %j', (value) => {
    expect(safeRedirect(value)).toBe('/');
  });

  it('rejects things that are not strings', () => {
    expect(safeRedirect(undefined)).toBe('/');
    expect(safeRedirect(null)).toBe('/');
    expect(safeRedirect(['/a'])).toBe('/');
    expect(safeRedirect('/' + 'a'.repeat(3000))).toBe('/');
  });

  it('builds the target from a location without the fragment', () => {
    expect(currentPathForRedirect({ pathname: '/account', searchStr: '?tab=security' })).toBe(
      '/account?tab=security',
    );
    expect(currentPathForRedirect({ pathname: '/sign-in' })).toBe('/');
  });

  it.each(['/..//evil.example', '/.//evil.example', '/%2e%2e//evil.example/x', '/a/../..//b'])(
    'never returns a network-path reference after normalizing %s',
    (value) => {
      expect(safeRedirect(value)).toBe('/');
    },
  );
});
