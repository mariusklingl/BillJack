// Colour arithmetic of the swatch picker. A colour is `#RRGGBB`; the picker works on the six digits.

/** The `#` that starts a colour value (kept apart from the digits: the lint forbids literals). */
export const HASH = '#';

const SIX_DIGITS = /^[0-9A-F]{6}$/;

/** `#1f4a5c`, `1F4A5C` → `1F4A5C`; anything else (wrong length, other characters) → `null`. */
export function readHexDigits(text: string): string | null {
  const digits = (text.startsWith(HASH) ? text.slice(1) : text).trim().toUpperCase();
  return SIX_DIGITS.test(digits) ? digits : null;
}

/** Digits → `#RRGGBB`. */
export function toColor(digits: string): string {
  return `${HASH}${digits.toUpperCase()}`;
}

function channel(digits: string, index: number): number {
  const value = Number.parseInt(digits.slice(index * 2, index * 2 + 2), 16) / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/** Contrast ratio of the colour on white paper (WCAG 2.x). The paper is white in both themes. */
export function contrastOnPaper(digits: string): number {
  const luminance =
    0.2126 * channel(digits, 0) + 0.7152 * channel(digits, 1) + 0.0722 * channel(digits, 2);
  return 1.05 / (luminance + 0.05);
}

/** `9,6` – one decimal, German comma. Rounded to the nearest tenth. */
export function formatRatio(ratio: number): string {
  return (Math.round(ratio * 10) / 10).toFixed(1).replace('.', ',');
}
