import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { AutomationMark } from './AutomationMark.tsx';

describe('AutomationMark', () => {
  it.each([
    ['remind', 'Erinnern'],
    ['draft', 'Entwurf'],
    ['lock', 'Festschreiben'],
    ['send', 'Senden'],
  ] as const)('mode %s says the fixed word "%s", the icon is decorative', (mode, word) => {
    render(<AutomationMark mode={mode} data-testid="m" />);
    const mark = screen.getByTestId('m');
    expect(mark).toHaveTextContent(word);
    expect(mark.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('colours only the icon of "Senden" in the accent', () => {
    render(
      <>
        <AutomationMark mode="send" data-testid="s" />
        <AutomationMark mode="draft" data-testid="d" />
      </>,
    );
    expect(screen.getByTestId('s').querySelector('svg')).toHaveClass('text-accent-text');
    expect(screen.getByTestId('d').querySelector('svg')).toHaveClass('text-muted');
    expect(screen.getByTestId('d')).toHaveClass('text-default');
  });

  it('shows a note behind the word, quieter than the word', () => {
    render(<AutomationMark mode="remind" note="· 3 Tage vorher" />);
    expect(screen.getByText('· 3 Tage vorher')).toHaveClass('text-muted', 'font-regular');
  });

  it('has the sizes sm and md', () => {
    render(
      <>
        <AutomationMark mode="lock" data-testid="sm" />
        <AutomationMark mode="lock" size="md" data-testid="md" />
      </>,
    );
    expect(screen.getByTestId('sm')).toHaveClass('text-meta-strong');
    expect(screen.getByTestId('sm').querySelector('svg')).toHaveClass('size-icon-sm');
    expect(screen.getByTestId('md')).toHaveClass('text-body-strong');
    expect(screen.getByTestId('md').querySelector('svg')).toHaveClass('size-icon');
  });

  it('passes ref, className and native attributes', () => {
    const ref = createRef<HTMLSpanElement>();
    render(<AutomationMark ref={ref} mode="draft" className="ml-2" data-x="1" data-testid="m" />);
    expect(ref.current).toBe(screen.getByTestId('m'));
    expect(screen.getByTestId('m')).toHaveClass('ml-2');
    expect(screen.getByTestId('m')).toHaveAttribute('data-x', '1');
  });
});
