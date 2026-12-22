import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Tabs, TabsPanel } from './Tabs.tsx';

const ITEMS = [
  { value: 'a', label: 'Übersicht' },
  { value: 'b', label: 'Rechnungen', count: 5, countLabel: '5 Rechnungen' },
  { value: 'c', label: 'Verlauf', disabled: true },
] as const;

describe('Tabs', () => {
  it('is a tablist with the first tab selected and its panel shown', () => {
    render(
      <Tabs aria-label="Kontakt" items={ITEMS}>
        <TabsPanel value="a">Übersichtsinhalt</TabsPanel>
        <TabsPanel value="b">Rechnungsinhalt</TabsPanel>
      </Tabs>,
    );
    expect(screen.getByRole('tablist', { name: 'Kontakt' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Übersicht' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Übersichtsinhalt');
  });

  it('has one tab stop; arrows switch and activate, Tab goes into the content', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Tabs aria-label="K" items={ITEMS} onValueChange={onValueChange}>
        <TabsPanel value="a">A</TabsPanel>
        <TabsPanel value="b">
          <button type="button">im Panel</button>
        </TabsPanel>
      </Tabs>,
    );
    await user.tab();
    expect(screen.getByRole('tab', { name: 'Übersicht' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(onValueChange).toHaveBeenCalledWith('b');
    expect(screen.getByRole('tab', { name: /Rechnungen/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await user.keyboard('{Tab}');
    expect(screen.getByRole('tabpanel')).toHaveFocus();
    await user.keyboard('{Tab}');
    expect(screen.getByRole('button', { name: 'im Panel' })).toHaveFocus();
  });

  it('jumps with Home and End and skips a disabled tab', async () => {
    const user = userEvent.setup();
    render(<Tabs aria-label="K" items={ITEMS} />);
    await user.tab();
    await user.keyboard('{End}');
    expect(screen.getByRole('tab', { name: /Rechnungen/ })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: 'Übersicht' })).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Verlauf' })).toBeDisabled();
  });

  it('shows a count named for screen readers, also when it is 0', () => {
    render(
      <Tabs
        aria-label="K"
        items={[
          { value: 'a', label: 'Offen', count: 0, countLabel: '0 offene Belege' },
          { value: 'b', label: 'Alle', count: 14, countTone: 'critical', countLabel: '14 Belege' },
        ]}
      />,
    );
    expect(screen.getByLabelText('0 offene Belege')).toHaveTextContent('0');
    expect(screen.getByRole('tab', { name: /Offen/ })).toBeEnabled();
  });

  it('is controlled through `value` and shows aside content', () => {
    render(<Tabs aria-label="K" items={ITEMS} value="b" aside="Stand heute" />);
    expect(screen.getByRole('tab', { name: /Rechnungen/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByText('Stand heute')).toBeInTheDocument();
  });
});
