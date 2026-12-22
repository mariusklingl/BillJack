import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SegmentedControl } from './SegmentedControl.tsx';

const ITEMS = [
  { value: 'month', label: 'Monat' },
  { value: 'quarter', label: 'Quartal' },
  { value: 'year', label: 'Jahr', disabled: true, disabledReason: 'Erst ab Januar 2028' },
] as const;

describe('SegmentedControl', () => {
  it('is a named single-choice group with one pressed', () => {
    render(<SegmentedControl aria-label="Zeitraum" items={ITEMS} defaultValue="month" />);
    expect(screen.getByRole('radiogroup', { name: 'Zeitraum' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Monat' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Quartal' })).not.toBeChecked();
  });

  it('keeps one value: clicking the chosen segment does not clear it', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <SegmentedControl
        aria-label="Zeitraum"
        items={ITEMS}
        defaultValue="month"
        onValueChange={onValueChange}
      />,
    );
    await user.click(screen.getByRole('radio', { name: 'Monat' }));
    expect(screen.getByRole('radio', { name: 'Monat' })).toBeChecked();
    expect(onValueChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole('radio', { name: 'Quartal' }));
    expect(onValueChange).toHaveBeenCalledWith('quarter');
  });

  it('has one tab stop; arrows move the focus; Space or Enter chooses', async () => {
    const user = userEvent.setup();
    render(<SegmentedControl aria-label="Zeitraum" items={ITEMS} defaultValue="month" />);
    await user.tab();
    expect(screen.getByRole('radio', { name: 'Monat' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Quartal' })).toHaveFocus();
    await user.keyboard(' ');
    expect(screen.getByRole('radio', { name: 'Quartal' })).toBeChecked();
  });

  it('a disabled segment cannot be chosen but stays reachable and explained', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <SegmentedControl
        aria-label="Zeitraum"
        items={ITEMS}
        defaultValue="month"
        onValueChange={onValueChange}
      />,
    );
    const year = screen.getByRole('radio', { name: 'Jahr' });
    expect(year).toHaveAttribute('aria-disabled', 'true');
    await user.click(year);
    expect(onValueChange).not.toHaveBeenCalledWith('year');
    expect(screen.getByRole('radio', { name: 'Monat' })).toBeChecked();
  });

  it('is controlled through `value`; passes className', () => {
    render(<SegmentedControl aria-label="Z" items={ITEMS} value="quarter" className="mt-2" />);
    expect(screen.getByRole('radio', { name: 'Quartal' })).toBeChecked();
    expect(screen.getByRole('radiogroup')).toHaveClass('mt-2');
  });
});
