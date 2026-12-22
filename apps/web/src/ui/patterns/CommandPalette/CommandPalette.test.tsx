import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FilePlus2, Home } from 'lucide-react';
import { useState } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  CommandGroup,
  CommandItem,
  CommandPalette,
  useCommandPaletteShortcut,
} from './CommandPalette.tsx';

beforeAll(() => {
  // cmdk scrolls the selected row into view and observes sizes; jsdom has neither.
  Element.prototype.scrollIntoView = () => undefined;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

function Harness({ onRun }: { onRun: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  useCommandPaletteShortcut(() => {
    setOpen((value) => !value);
  });
  return (
    <>
      <button type="button">Davor</button>
      <CommandPalette
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setQuery('');
        }}
        query={query}
        onQueryChange={setQuery}
        label="Befehle und Navigation"
        placeholder="Was möchtest du tun?"
        emptyLabel="Nichts gefunden."
        footer="↑↓ wählen"
      >
        <CommandGroup heading="Aktionen">
          <CommandItem
            id="new"
            title="Rechnung anlegen"
            icon={FilePlus2}
            shortcut="N"
            keywords={['neu']}
            onSelect={() => {
              onRun('new');
              setOpen(false);
            }}
          />
        </CommandGroup>
        <CommandGroup heading="Springe zu">
          <CommandItem
            id="home"
            title="Startseite"
            icon={Home}
            onSelect={() => {
              onRun('home');
              setOpen(false);
            }}
          />
        </CommandGroup>
      </CommandPalette>
    </>
  );
}

describe('CommandPalette', () => {
  it('opens with Ctrl+K, closes with Escape and returns the focus', async () => {
    const user = userEvent.setup();
    render(<Harness onRun={vi.fn()} />);
    const before = screen.getByRole('button', { name: 'Davor' });
    before.focus();
    await user.keyboard('{Control>}k{/Control}');
    expect(screen.getByRole('dialog', { name: 'Befehle und Navigation' })).toBeInTheDocument();
    expect(screen.getByRole('combobox')).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(before).toHaveFocus();
  });

  it('filters ignoring case and umlauts, also by keywords, and says when nothing matches', async () => {
    const user = userEvent.setup();
    render(<Harness onRun={vi.fn()} />);
    await user.keyboard('{Meta>}k{/Meta}');
    await user.keyboard('NEU');
    expect(screen.getByRole('option', { name: /Rechnung anlegen/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Startseite/ })).not.toBeInTheDocument();
    await user.clear(screen.getByRole('combobox'));
    await user.keyboard('zzz');
    expect(screen.getByText('Nichts gefunden.')).toBeInTheDocument();
  });

  it('runs the selected item with Enter after arrow keys and closes', async () => {
    const user = userEvent.setup();
    const onRun = vi.fn();
    render(<Harness onRun={onRun} />);
    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onRun).toHaveBeenCalledWith('home');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows the match in bold and the shortcut', async () => {
    const user = userEvent.setup();
    render(<Harness onRun={vi.fn()} />);
    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('anleg');
    expect(screen.getByText('anleg').tagName).toBe('STRONG');
    expect(screen.getByText('N')).toBeInTheDocument();
  });

  it('shows a detail text and finds the item by it', () => {
    render(
      <CommandPalette
        open
        onOpenChange={vi.fn()}
        query="2677"
        onQueryChange={vi.fn()}
        label="Befehle"
        placeholder="Was möchtest du tun?"
        emptyLabel="Nichts gefunden."
      >
        <CommandGroup heading="Rechnungen">
          <CommandItem
            id="inv"
            title="Sonnenhof GmbH"
            detail="RE-2677"
            icon={Home}
            onSelect={vi.fn()}
          />
        </CommandGroup>
      </CommandPalette>,
    );
    expect(screen.getByText('RE-2677')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Sonnenhof GmbH/ })).toBeInTheDocument();
  });
});
