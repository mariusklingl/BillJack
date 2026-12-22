// Tiny element helpers: the package has no JSX (the API runs it with `node`, which only strips types).
import { createElement, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { Image, Text, View } from '@react-pdf/renderer';
import { COLORS, SIZES } from './geometry.ts';
import { FONT_STACK } from './fonts.ts';

/** One style object of react-pdf (its own type package is not a dependency of ours). */
export type Style = Exclude<
  NonNullable<ComponentProps<typeof View>['style']>,
  readonly unknown[] | boolean
>;

interface BoxProps {
  style?: Style;
  fixed?: boolean;
  wrap?: boolean;
  minPresenceAhead?: number;
  render?: (props: { pageNumber: number; subPageNumber: number }) => ReactNode;
}

export function view(props: BoxProps, ...children: ReactNode[]): ReactElement {
  return createElement(View, props, ...children);
}

interface TextProps {
  style?: Style;
  fixed?: boolean;
  wrap?: boolean;
  render?: (props: { pageNumber: number; totalPages: number }) => string;
}

export function text(props: TextProps, ...children: ReactNode[]): ReactElement {
  return createElement(Text, props, ...children);
}

export function image(source: { data: Buffer; format: 'png' | 'jpg' }, style: Style): ReactElement {
  return createElement(Image, { src: source, style });
}

// No `lineHeight` anywhere: set on the page or a parent it makes react-pdf drop `render` texts
// (the page number), and the line spacing of Source Sans 3 is fine as it is.

/** Base text style of the sheet. */
export const baseText: Style = {
  fontFamily: FONT_STACK,
  fontSize: SIZES.body,
  fontWeight: 400,
  color: COLORS.text,
};
