import type { ComponentProps } from 'react';
import { swatchText } from './ColorSwatchPicker.messages.ts';
import { toColor } from './color.ts';

export type ColorSwatch = {
  /** Short, concrete name ("Petrol"): tooltip and name for screen readers. */
  name: string;
  /** `#RRGGBB`. */
  value: string;
  /** Theme token (`color-doc-swatch-1`): the field is drawn with it instead of with `value`. */
  token?: string;
  /** Native attributes of this swatch's radio input (`data-*`, `aria-describedby`). */
  inputProps?: Omit<ComponentProps<'input'>, 'type' | 'name' | 'value' | 'checked' | 'onChange'> &
    Record<`data-${string}`, string | undefined>;
};

/**
 * The eight fixed colours of the document template (`color-doc-swatch-1…8`, equal in both themes,
 * each at least 4,5 : 1 on the white paper). `ColorSwatchPicker.test.tsx` checks the digits against
 * `ui/tokens.css`.
 */
export const DOC_SWATCHES: readonly ColorSwatch[] = [
  { name: swatchText('petrol'), value: toColor('1F4A5C'), token: 'color-doc-swatch-1' },
  { name: swatchText('ink'), value: toColor('24406E'), token: 'color-doc-swatch-2' },
  { name: swatchText('fir'), value: toColor('2F5D46'), token: 'color-doc-swatch-3' },
  { name: swatchText('olive'), value: toColor('4F5A1E'), token: 'color-doc-swatch-4' },
  { name: swatchText('plum'), value: toColor('5B2F55'), token: 'color-doc-swatch-5' },
  { name: swatchText('wine'), value: toColor('8A2B36'), token: 'color-doc-swatch-6' },
  { name: swatchText('copper'), value: toColor('7A4517'), token: 'color-doc-swatch-7' },
  { name: swatchText('graphite'), value: toColor('3B3E43'), token: 'color-doc-swatch-8' },
];
