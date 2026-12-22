import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Home, Settings } from 'lucide-react';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '../../primitives/Tooltip/index.ts';
import {
  Sidebar,
  SidebarAccount,
  SidebarNav,
  SidebarSearch,
  type SidebarItem,
  type SidebarLinkProps,
} from './Sidebar.tsx';

function Link({ href, className, children, ...rest }: SidebarLinkProps) {
  return (
    <a href={href} className={className} {...rest}>
      {children}
    </a>
  );
}

const items: SidebarItem[] = [
  { id: 'home', label: 'Start', icon: Home, href: '/', section: 'main' },
  {
    id: 'inv',
    label: 'Rechnungen',
    icon: Settings,
    href: '/invoices',
    section: 'main',
    children: [{ id: 'new', label: 'Neu', href: '/invoices/new' }],
  },
  { id: 'team', label: 'Team', icon: Settings, href: '/team', section: 'manage' },
];

function renderNav(path: string, collapsed = false) {
  return render(
    <TooltipProvider>
      <Sidebar collapsed={collapsed}>
        <SidebarNav
          label="Hauptnavigation"
          items={items}
          currentPath={path}
          linkComponent={Link}
          sectionLabels={{ main: 'Arbeit', manage: 'Verwalten' }}
        />
      </Sidebar>
    </TooltipProvider>,
  );
}

describe('Sidebar', () => {
  it('is a navigation landmark with links; the current page has aria-current', () => {
    renderNav('/invoices/new');
    const nav = screen.getByRole('navigation', { name: 'Hauptnavigation' });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Rechnungen' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Start' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Neu' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('Verwalten')).toBeInTheDocument();
  });

  it('start is current only on "/" (no prefix match)', () => {
    renderNav('/');
    expect(screen.getByRole('link', { name: 'Start' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('link', { name: 'Neu' })).not.toBeInTheDocument();
  });

  it('collapsed: icons only, names stay for screen readers, sections and sub items go', () => {
    renderNav('/invoices', true);
    expect(screen.getByRole('link', { name: 'Rechnungen' })).toBeInTheDocument();
    expect(screen.queryByText('Verwalten')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Neu' })).not.toBeInTheDocument();
  });

  it('the collapse button reports its state and calls back', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Sidebar collapsed={false} onCollapsedChange={onChange} />);
    const button = screen.getByRole('button', { name: 'Navigation einklappen' });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    await user.click(button);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('search and account are buttons with names and keep ref and className', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(
      <TooltipProvider>
        <Sidebar>
          <SidebarSearch label="Suchen und Befehle" shortcut="⌘K" onClick={onClick} />
          <SidebarAccount
            ref={ref}
            className="w-label"
            name="Jana Petersen"
            detail="Inhaber:in"
            initials="JP"
          />
        </Sidebar>
      </TooltipProvider>,
    );
    await user.click(screen.getByRole('button', { name: /Suchen und Befehle/ }));
    expect(onClick).toHaveBeenCalledOnce();
    const account = screen.getByRole('button', { name: /Jana Petersen/ });
    expect(ref.current).toBe(account);
    expect(account).toHaveClass('w-label');
  });

  it('forwards className to the frame', () => {
    render(<Sidebar className="w-label" data-testid="side" />);
    expect(screen.getByTestId('side')).toHaveClass('w-label');
  });
});
