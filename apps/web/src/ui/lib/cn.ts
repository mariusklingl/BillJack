import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/*
 * The theme (ui/tokens.css) replaces Tailwind's defaults with the design tokens. tailwind-merge
 * has to know the theme's own names, otherwise it cannot tell `text-title` (a text style) from
 * `text-muted` (a colour) and would drop one of two classes that belong together.
 * Keep these lists in sync with tokens.css; ui/lib/cn.test.ts checks the important cases.
 */
const TEXT_STYLES = [
  'figure',
  'title',
  'figure-sm',
  'section',
  'subsection',
  'strong',
  'body',
  'body-strong',
  'meta',
  'meta-strong',
  'caps',
  'button',
  'badge',
  'kbd',
  'code',
  'doc-sender',
  'doc-subject',
  'doc-body',
  'doc-table',
  'doc-info',
  'doc-head',
  'doc-total',
  'doc-small',
  'doc-mark',
];

const TEXT_COLORS = ['default', 'muted', 'hint', 'disabled', 'on-accent'];

const SURFACES = [
  'surface',
  'surface-nav',
  'surface-raised',
  'surface-field',
  'surface-tray',
  'surface-selected',
  'surface-hover',
  'surface-disabled',
];

const COLORS = [
  ...SURFACES,
  'line',
  'line-strong',
  'line-field',
  'line-total',
  'line-on-accent',
  'accent',
  'accent-hover',
  'accent-pressed',
  'accent-text',
  'focus',
  'status-positive',
  'status-positive-line',
  'status-warning',
  'status-warning-line',
  'status-critical',
  'status-critical-line',
  'status-info',
  'status-info-line',
  'status-neutral',
  'status-muted',
  'critical-surface',
  'chart-income',
  'chart-expense',
  'chart-axis',
  'chart-grid',
  'progress-track',
  'progress-fill',
  'doc-paper',
  'doc-text',
  'doc-text-muted',
  'doc-line',
  'doc-accent',
  'scrim',
  ...TEXT_COLORS,
  // `border-text-muted` & co.: the text colours are colours, too.
  'text',
  'text-muted',
  'text-hint',
  'text-disabled',
  'text-on-accent',
];

/** Every `--size-*` of tokens.css (cn.test.ts compares the two lists). */
export const NAMED_SIZES = [
  'control',
  'control-sm',
  'row',
  'row-compact',
  'badge',
  'kbd',
  'icon-sm',
  'icon',
  'icon-lg',
  'nav-item',
  'nav-subitem',
  'avatar',
  'progress',
  'progress-bar',
  'check',
  'sidebar',
  'sidebar-collapsed',
  'column-primary-min',
  'column-secondary-min',
  'content-text',
  'paper-preview',
  'sheet',
  'dialog',
  'dialog-sm',
  'menu-min',
  'menu-max',
  'tooltip-max',
  'label',
  'field-min',
  'search-field',
  'date-range',
  'subnav',
  'chart-plot',
  'meter',
  'toast',
  'palette',
  'palette-max',
  'qr',
  'popover',
  'col-qty',
  'col-unit',
  'col-price',
  'col-amount',
  'col-lead-max',
  'auth-card',
];

const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: TEXT_STYLES,
      color: COLORS,
      radius: ['paper', 'badge', 'kbd', 'control', 'panel', 'round'],
      shadow: ['paper', 'overlay'],
      spacing: NAMED_SIZES,
      font: ['regular', 'semibold', 'bold'],
      tracking: ['tight', 'caps', 'doc-caps', 'code'],
    },
    classGroups: {
      // Text styles set size, line height, weight and letter spacing together.
      'font-size': [{ text: TEXT_STYLES }],
      'text-color': [{ text: TEXT_COLORS }],
      z: [{ z: ['sticky', 'sidebar', 'scrim', 'dialog', 'popover', 'toast', 'tooltip'] }],
      'border-w': [{ border: ['hairline', 'tab'] }],
      // Every side: without these `border-t-hairline` counts as a border colour and a following
      // `border-line` would remove it (and with it the line).
      'border-w-t': [{ 'border-t': ['hairline', 'tab'] }],
      'border-w-r': [{ 'border-r': ['hairline', 'tab'] }],
      'border-w-b': [{ 'border-b': ['hairline', 'tab', 'total'] }],
      'border-w-l': [{ 'border-l': ['hairline', 'tab'] }],
      duration: [{ duration: ['hover', 'confirm', 'fade', 'move', 'tooltip-delay', 'toast'] }],
      ease: [{ ease: ['fade', 'exit', 'move', 'confirm'] }],
    },
  },
});

/** Joins class names and resolves conflicts: the class given last wins. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
