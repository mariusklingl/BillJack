// Display text of a shortcut ("⌘↵") → value for `aria-keyshortcuts` ("Meta+Enter").
const KEY_NAMES: Readonly<Record<string, string>> = {
  '⌘': 'Meta',
  '⇧': 'Shift',
  '⌥': 'Alt',
  '⌃': 'Control',
  '↵': 'Enter',
  Esc: 'Escape',
  '↑': 'ArrowUp',
  '↓': 'ArrowDown',
  '←': 'ArrowLeft',
  '→': 'ArrowRight',
  Strg: 'Control',
};

const MODIFIERS = /^[⌘⇧⌥⌃]+/u;

/** `"⌘↵"` → `"Meta+Enter"`, `"N"` → `"N"`, `"⇧⌘Z"` → `"Shift+Meta+Z"`. */
export function toAriaKeyShortcuts(shortcut: string): string {
  const modifiers = MODIFIERS.exec(shortcut)?.[0] ?? '';
  const key = shortcut.slice(modifiers.length);
  const parts = [...modifiers].map((modifier) => KEY_NAMES[modifier] ?? modifier);
  parts.push(KEY_NAMES[key] ?? key);
  return parts.join('+');
}
