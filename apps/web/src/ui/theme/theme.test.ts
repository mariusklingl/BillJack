import initScript from '../../../public/theme-init.js?raw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  THEME_STORAGE_KEY,
  readThemeChoice,
  resetThemeCache,
  resolveTheme,
  setThemeChoice,
} from './theme.ts';

function systemPrefersDark(dark: boolean): void {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      ({
        matches: dark,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  resetThemeCache();
});

describe('theme', () => {
  it('defaults to the system choice and resolves it from the media query', () => {
    expect(readThemeChoice()).toBe('system');
    systemPrefersDark(true);
    expect(resolveTheme('system')).toBe('dark');
    systemPrefersDark(false);
    expect(resolveTheme('system')).toBe('light');
  });

  it('keeps an explicit choice in the browser and changes only data-theme', () => {
    setThemeChoice('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.getAttributeNames()).toEqual(['data-theme']);
    setThemeChoice('system');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it('ignores a stored value that is not a choice', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'purple');
    expect(readThemeChoice()).toBe('system');
  });
});

describe('theme-init.js (runs before the first paint)', () => {
  const cases = [
    { stored: null, dark: false, expected: 'light' },
    { stored: null, dark: true, expected: 'dark' },
    { stored: 'light', dark: true, expected: 'light' },
    { stored: 'dark', dark: false, expected: 'dark' },
    { stored: 'purple', dark: true, expected: 'dark' },
  ] as const;

  function runInit(stored: string | null, dark: boolean): string | null {
    const attributes = new Map<string, string>();
    const fakeWindow = { matchMedia: () => ({ matches: dark }) };
    const fakeStorage = { getItem: () => stored };
    const fakeDocument = {
      documentElement: {
        setAttribute: (name: string, value: string) => attributes.set(name, value),
      },
    };
    // The file is a classic script that cannot be imported; it is run against fakes here.
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const run: unknown = new Function('window', 'localStorage', 'document', initScript);
    if (typeof run !== 'function') throw new Error('init script did not compile');
    Reflect.apply(run, undefined, [fakeWindow, fakeStorage, fakeDocument]);
    return attributes.get('data-theme') ?? null;
  }

  for (const { stored, dark, expected } of cases) {
    it(`applies "${expected}" for stored=${String(stored)} and system dark=${String(dark)}`, () => {
      expect(runInit(stored, dark)).toBe(expected);
      systemPrefersDark(dark);
      if (stored) window.localStorage.setItem(THEME_STORAGE_KEY, stored);
      expect(resolveTheme(readThemeChoice())).toBe(expected);
    });
  }
});
