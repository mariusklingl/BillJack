// Source Sans 3 from `@fontsource/source-sans-3` (woff files), embedded into every PDF.
// Nothing is fetched at run time; the paths come from the installed package.
import { createRequire } from 'node:module';
import { Font } from '@react-pdf/renderer';
import { wordBreaks } from './format.ts';

export const FONT_FAMILY = 'SourceSans3';
export const FONT_FAMILY_EXTENDED = 'SourceSans3Ext';
/** The family list a style uses: Latin first, Latin Extended (Polish, Czech …) as fallback. */
export const FONT_STACK = [FONT_FAMILY, FONT_FAMILY_EXTENDED];

const require = createRequire(import.meta.url);
const file = (subset: 'latin' | 'latin-ext', weight: 400 | 600, style: 'normal' | 'italic') =>
  require.resolve(
    `@fontsource/source-sans-3/files/source-sans-3-${subset}-${weight}-${style}.woff`,
  );

function family(subset: 'latin' | 'latin-ext') {
  return [
    { src: file(subset, 400, 'normal'), fontWeight: 400, fontStyle: 'normal' as const },
    { src: file(subset, 600, 'normal'), fontWeight: 600, fontStyle: 'normal' as const },
    { src: file(subset, 400, 'italic'), fontWeight: 400, fontStyle: 'italic' as const },
    { src: file(subset, 600, 'italic'), fontWeight: 600, fontStyle: 'italic' as const },
  ];
}

let registered = false;

/** Registers the fonts once per process and hooks word breaking (only very long words are cut). */
export function registerFonts(): void {
  if (registered) return;
  Font.register({ family: FONT_FAMILY, fonts: family('latin') });
  Font.register({ family: FONT_FAMILY_EXTENDED, fonts: family('latin-ext') });
  Font.registerHyphenationCallback(wordBreaks);
  registered = true;
}
