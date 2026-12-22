// Vitest set-up for component tests: jest-dom matchers, cleanup and the few browser APIs that
// jsdom lacks and that Radix (menus, select, popover) relies on.
import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';

// `findBy…` and `waitFor` give up after one second by default. A first render with lazy parts
// takes longer than that on a small CI runner; the limit only matters when something is missing.
configure({ asyncUtilTimeout: 5000 });

// A console error is a defect, not noise: React reports a missing key, an unknown attribute or a
// state change outside `act` there and nowhere else. A test that causes one fails. A test that
// expects an error replaces `console.error` itself (`vi.spyOn(console, 'error')`).
const consoleErrors: string[] = [];
const originalConsoleError = console.error;

beforeEach(() => {
  consoleErrors.length = 0;
  console.error = (...parts: unknown[]) => {
    consoleErrors.push(
      parts.map((part) => (part instanceof Error ? part.message : String(part))).join(' '),
    );
  };
});

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute('data-theme');
  window.localStorage.clear();
  console.error = originalConsoleError;
  if (consoleErrors.length > 0) {
    const text = consoleErrors.join('\n---\n');
    consoleErrors.length = 0;
    throw new Error(`console.error was called during the test:\n${text}`);
  }
});

class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
vi.stubGlobal('ResizeObserver', ResizeObserverStub);

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string): MediaQueryList => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }),
});

// Radix and cmdk call these; jsdom has no layout engine.
Element.prototype.scrollIntoView = () => {};
Element.prototype.hasPointerCapture = () => false;
Element.prototype.setPointerCapture = () => {};
Element.prototype.releasePointerCapture = () => {};
