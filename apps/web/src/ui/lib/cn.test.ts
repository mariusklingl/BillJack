import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { cn, NAMED_SIZES } from './cn.ts';

describe('cn', () => {
  it('joins and skips falsy values', () => {
    expect(cn('a', false, undefined, null, 'b', { c: true, d: false })).toBe('a b c');
  });

  it('lets the class given last win within one group', () => {
    expect(cn('p-2', 'p-4')).toBe('p-4');
    expect(cn('h-control', 'h-control-sm')).toBe('h-control-sm');
    expect(cn('rounded-control', 'rounded-panel')).toBe('rounded-panel');
    expect(cn('bg-surface-raised', 'bg-surface-hover')).toBe('bg-surface-hover');
  });

  it('keeps a text style and a text colour together', () => {
    expect(cn('text-title', 'text-muted')).toBe('text-title text-muted');
    expect(cn('text-body', 'text-on-accent', 'text-meta')).toBe('text-on-accent text-meta');
    expect(cn('text-default', 'text-hint')).toBe('text-hint');
    expect(cn('text-status-critical', 'text-accent-text')).toBe('text-accent-text');
  });

  it('knows the theme shadows, borders and layers', () => {
    expect(cn('shadow-overlay', 'shadow-paper')).toBe('shadow-paper');
    expect(cn('border-hairline', 'border-line', 'border-line-strong')).toBe(
      'border-hairline border-line-strong',
    );
    expect(cn('border-b-hairline', 'border-b-tab')).toBe('border-b-tab');
    // A width on one side and a colour belong together, on every side.
    for (const side of ['t', 'r', 'b', 'l']) {
      expect(cn(`border-${side}-hairline`, 'border-line')).toBe(
        `border-${side}-hairline border-line`,
      );
      expect(cn(`border-${side}-hairline`, `border-${side}-tab`)).toBe(`border-${side}-tab`);
    }
    expect(cn('z-dialog', 'z-popover')).toBe('z-popover');
    expect(cn('duration-hover', 'duration-fade')).toBe('duration-fade');
  });

  it('knows every size of the theme: a width given last replaces `w-full`', () => {
    // A size missing here is not seen as a width, `w-full` stays next to it and wins in the CSS.
    // Read from disk (the tests run in the package folder): the set-up switches CSS imports off.
    const tokens = readFileSync('src/ui/tokens.css', 'utf8');
    const inTheme = [...tokens.matchAll(/--size-([a-z0-9-]+):/g)]
      .map((match) => match[1] ?? '')
      .filter((name) => !name.startsWith('breakpoint-'));
    expect([...new Set(inTheme)].sort()).toEqual([...NAMED_SIZES].sort());
    for (const name of NAMED_SIZES) expect(cn('w-full', `w-${name}`)).toBe(`w-${name}`);
  });

  it('does not merge unrelated classes', () => {
    expect(cn('w-sidebar', 'h-control', 'gap-2', 'px-3.5')).toBe(
      'w-sidebar h-control gap-2 px-3.5',
    );
    expect(cn('font-semibold', 'text-button')).toBe('font-semibold text-button');
  });
});
