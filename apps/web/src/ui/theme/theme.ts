// Light/dark mode. `data-theme` on <html> is the only thing that changes (the tokens do the
// rest). The choice is kept in the browser; "system" follows the operating system.
// public/theme-init.js applies it before the first paint – keep both in sync.
import { useSyncExternalStore } from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'billjack.theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === 'system' || value === 'light' || value === 'dark';
}

export function readThemeChoice(): ThemeChoice {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeChoice(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
}

export function resolveTheme(choice: ThemeChoice): ResolvedTheme {
  if (choice === 'system') return window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light';
  return choice;
}

const listeners = new Set<() => void>();
let current: ThemeChoice | undefined;

function applyTheme(choice: ThemeChoice): void {
  document.documentElement.setAttribute('data-theme', resolveTheme(choice));
}

function emit(): void {
  for (const listener of listeners) listener();
}

export function setThemeChoice(choice: ThemeChoice): void {
  current = choice;
  try {
    if (choice === 'system') window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, choice);
  } catch {
    // Storage may be blocked; the choice then only lasts for this page view.
  }
  applyTheme(choice);
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const media = window.matchMedia(DARK_QUERY);
  const onSystemChange = () => {
    if ((current ?? readThemeChoice()) === 'system') applyTheme('system');
    listener();
  };
  media.addEventListener('change', onSystemChange);
  return () => {
    listeners.delete(listener);
    media.removeEventListener('change', onSystemChange);
  };
}

function getSnapshot(): ThemeChoice {
  current ??= readThemeChoice();
  return current;
}

/** The chosen theme ("system", "light", "dark") and a setter. */
export function useThemeChoice(): readonly [ThemeChoice, (choice: ThemeChoice) => void] {
  const choice = useSyncExternalStore(subscribe, getSnapshot, () => 'system' as const);
  return [choice, setThemeChoice];
}

/** Test helper: forget the cached choice. */
export function resetThemeCache(): void {
  current = undefined;
}
