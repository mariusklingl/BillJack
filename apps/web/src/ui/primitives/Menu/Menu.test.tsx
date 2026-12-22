import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Copy } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '../Button/index.ts';
import { ContextMenu, Menu } from './Menu.tsx';

function Example({ onDuplicate = vi.fn(), onCancel = vi.fn() }) {
  return (
    <Menu trigger={<Button variant="secondary">Aktionen</Button>}>
      <Menu.Item icon={Copy} shortcut="D" onSelect={onDuplicate}>
        Duplizieren
      </Menu.Item>
      <Menu.Item disabled hint="Festgeschriebene Rechnungen können nicht gelöscht werden.">
        Löschen
      </Menu.Item>
      <Menu.Separator />
      <Menu.Group label="Gefährlich">
        <Menu.Item tone="critical" onSelect={onCancel}>
          Stornieren …
        </Menu.Item>
      </Menu.Group>
    </Menu>
  );
}

describe('Menu', () => {
  it('opens from the trigger with Enter, names the items and marks the trigger as a menu opener', async () => {
    const user = userEvent.setup();
    render(<Example />);
    const trigger = screen.getByRole('button', { name: 'Aktionen' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    await user.tab();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('menu')).toBeInTheDocument();
    expect(screen.getAllByRole('menuitem')).toHaveLength(3);
    expect(screen.getByRole('group', { name: 'Gefährlich' })).toBeInTheDocument();
    expect(screen.getByRole('separator')).toBeInTheDocument();
  });

  it('moves with arrows, triggers with Enter, closes and returns focus', async () => {
    const user = userEvent.setup();
    const onDuplicate = vi.fn();
    render(<Example onDuplicate={onDuplicate} />);
    await user.click(screen.getByRole('button', { name: 'Aktionen' }));
    await screen.findByRole('menu');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onDuplicate).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('button', { name: 'Aktionen' })).toHaveFocus();
  });

  it('Escape closes without triggering anything', async () => {
    const user = userEvent.setup();
    const onDuplicate = vi.fn();
    render(<Example onDuplicate={onDuplicate} />);
    await user.click(screen.getByRole('button', { name: 'Aktionen' }));
    await screen.findByRole('menu');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onDuplicate).not.toHaveBeenCalled();
  });

  it('keeps a disabled item reachable, explains it and does not trigger it', async () => {
    const user = userEvent.setup();
    render(<Example />);
    await user.click(screen.getByRole('button', { name: 'Aktionen' }));
    const disabled = await screen.findByRole('menuitem', { name: /Löschen/ });
    expect(disabled).toHaveAttribute('aria-disabled', 'true');
    expect(disabled).toHaveAccessibleDescription(
      'Festgeschriebene Rechnungen können nicht gelöscht werden.',
    );
    await user.click(disabled);
    expect(screen.getByRole('menu')).toBeInTheDocument(); // stays open
  });

  it('exposes the shortcut for assistive technology and shows the key', async () => {
    const user = userEvent.setup();
    render(<Example />);
    await user.click(screen.getByRole('button', { name: 'Aktionen' }));
    const item = await screen.findByRole('menuitem', { name: /Duplizieren/ });
    expect(item).toHaveAttribute('aria-keyshortcuts', 'D');
    expect(item).toHaveTextContent('D');
  });

  it('lets critical items run their action (which opens a dialog elsewhere)', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(<Example onCancel={onCancel} />);
    await user.click(screen.getByRole('button', { name: 'Aktionen' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Stornieren …' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe('Menu radio entries and side', () => {
  function Workspaces({ onChange = vi.fn() }: { onChange?: (value: string) => void }) {
    return (
      <Menu side="top" trigger={<Button variant="secondary">Konto</Button>}>
        <Menu.RadioGroup label="Arbeitsbereich" value="a" onValueChange={onChange}>
          <Menu.RadioItem value="a">Musterfirma</Menu.RadioItem>
          <Menu.RadioItem value="b">Beispiel Studio</Menu.RadioItem>
        </Menu.RadioGroup>
      </Menu>
    );
  }

  it('shows one chosen entry as menuitemradio with aria-checked, named by its text', async () => {
    const user = userEvent.setup();
    render(<Workspaces />);
    await user.click(screen.getByRole('button', { name: 'Konto' }));
    expect(await screen.findByRole('group', { name: 'Arbeitsbereich' })).toBeInTheDocument();
    expect(screen.getByRole('menuitemradio', { name: 'Musterfirma' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('menuitemradio', { name: 'Beispiel Studio' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  it('chooses with the keyboard and reports the value, then closes', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Workspaces onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: 'Konto' }));
    await screen.findByRole('menu');
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenCalledWith('b');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('opens on the side that was asked for', async () => {
    const user = userEvent.setup();
    render(<Workspaces />);
    await user.click(screen.getByRole('button', { name: 'Konto' }));
    expect(await screen.findByRole('menu')).toHaveAttribute('data-side', 'top');
  });
});

describe('ContextMenu', () => {
  it('opens on right click with the same items', async () => {
    render(
      <ContextMenu
        menu={
          <Menu.Item shortcut="D" icon={Copy}>
            Duplizieren
          </Menu.Item>
        }
      >
        <div>Zeile RE-2044</div>
      </ContextMenu>,
    );
    fireEvent.contextMenu(screen.getByText('Zeile RE-2044'));
    expect(await screen.findByRole('menuitem', { name: /Duplizieren/ })).toBeInTheDocument();
  });
});
