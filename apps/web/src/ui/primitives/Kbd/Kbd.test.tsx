import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { Kbd, KbdGroup } from './Kbd.tsx';
import { toAriaKeyShortcuts } from './shortcut.ts';

describe('Kbd', () => {
  it('is a <kbd> with the key as its text; a lone symbol can carry a name', () => {
    render(
      <>
        <Kbd>N</Kbd>
        <Kbd aria-label="Befehl Eingabe">⌘↵</Kbd>
      </>,
    );
    expect(screen.getByText('N').tagName).toBe('KBD');
    expect(screen.getByLabelText('Befehl Eingabe')).toBeInTheDocument();
  });

  it('has a tone for the accent surface and a disabled look', () => {
    render(
      <>
        <Kbd tone="on-accent">A</Kbd>
        <Kbd disabled>B</Kbd>
      </>,
    );
    expect(screen.getByText('A')).toHaveClass('border-line-on-accent', 'text-on-accent');
    expect(screen.getByText('B')).toHaveClass('border-line', 'text-disabled');
  });

  it('passes ref, className and native attributes', () => {
    const ref = createRef<HTMLElement>();
    render(
      <Kbd ref={ref} className="ml-2" data-x="1">
        N
      </Kbd>,
    );
    expect(ref.current).toBe(screen.getByText('N'));
    expect(ref.current).toHaveClass('ml-2', 'h-kbd');
    expect(ref.current).toHaveAttribute('data-x', '1');
  });
});

describe('KbdGroup', () => {
  it('shows alternatives side by side', () => {
    render(<KbdGroup keys={['J', 'K']} />);
    expect(screen.getByText('J')).toBeInTheDocument();
    expect(screen.getByText('K')).toBeInTheDocument();
  });

  it('names a sequence "G, dann R" and shows the word between the keys', () => {
    render(<KbdGroup keys={['G', 'R']} mode="sequence" />);
    expect(screen.getByRole('group', { name: 'G, dann R' })).toBeInTheDocument();
    expect(screen.getByText('dann')).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('toAriaKeyShortcuts', () => {
  it('translates display text into aria-keyshortcuts', () => {
    expect(toAriaKeyShortcuts('⌘↵')).toBe('Meta+Enter');
    expect(toAriaKeyShortcuts('N')).toBe('N');
    expect(toAriaKeyShortcuts('⇧⌘Z')).toBe('Shift+Meta+Z');
    expect(toAriaKeyShortcuts('Esc')).toBe('Escape');
  });
});
