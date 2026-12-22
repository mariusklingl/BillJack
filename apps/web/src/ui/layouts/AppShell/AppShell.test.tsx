import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { TopBar } from '../../patterns/TopBar/index.ts';
import { AppShell } from './AppShell.tsx';

function setViewport(narrow: boolean, medium = narrow) {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('767') ? narrow : medium,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
}

afterEach(() => {
  window.localStorage.clear();
});

function shell() {
  return (
    <AppShell
      sidebar={({ collapsed, setCollapsed, drawer }) => (
        <nav
          aria-label="Navigation"
          data-collapsed={String(collapsed)}
          data-drawer={String(drawer)}
        >
          <button
            type="button"
            onClick={() => {
              setCollapsed(!collapsed);
            }}
          >
            umschalten
          </button>
          <a href="/x">Ziel</a>
        </nav>
      )}
      topBar={({ drawerOpen, toggleDrawer, drawerId, narrow }) => (
        <TopBar
          title="Seite"
          navOpen={drawerOpen}
          navControls={drawerId}
          {...(narrow ? { onNavToggle: toggleDrawer } : {})}
        />
      )}
    >
      <h1>Inhalt</h1>
    </AppShell>
  );
}

describe('AppShell', () => {
  it('wide: sidebar next to one main landmark; the skip link moves focus to main', async () => {
    setViewport(false, false);
    const user = userEvent.setup();
    render(shell());
    expect(screen.getByRole('navigation', { name: 'Navigation' })).toHaveAttribute(
      'data-collapsed',
      'false',
    );
    expect(screen.getAllByRole('main')).toHaveLength(1);
    await user.tab();
    expect(screen.getByRole('button', { name: 'Zum Inhalt springen' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('medium: collapsed by default; the choice is remembered', async () => {
    setViewport(false, true);
    const user = userEvent.setup();
    const { unmount } = render(shell());
    expect(screen.getByRole('navigation')).toHaveAttribute('data-collapsed', 'true');
    await user.click(screen.getByRole('button', { name: 'umschalten' }));
    expect(screen.getByRole('navigation')).toHaveAttribute('data-collapsed', 'false');
    expect(window.localStorage.getItem('billjack.sidebar')).toBe('expanded');
    unmount();
    render(shell());
    expect(screen.getByRole('navigation')).toHaveAttribute('data-collapsed', 'false');
  });

  it('narrow: the navigation is a drawer; the button reports it; a link closes it; Escape closes it', async () => {
    setViewport(true);
    const user = userEvent.setup();
    render(shell());
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    const open = screen.getByRole('button', { name: 'Navigation öffnen' });
    expect(open).toHaveAttribute('aria-expanded', 'false');
    await user.click(open);
    expect(screen.getByRole('dialog', { name: 'Navigation' })).toBeInTheDocument();
    expect(screen.getByRole('navigation')).toHaveAttribute('data-drawer', 'true');
    expect(screen.getByRole('navigation')).toHaveAttribute('data-collapsed', 'false');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(open).toHaveFocus();
    await user.click(open);
    await user.click(screen.getByRole('link', { name: 'Ziel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
