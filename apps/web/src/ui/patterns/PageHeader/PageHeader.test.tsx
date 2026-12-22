import type { ComponentProps } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '../../primitives/Button/index.ts';
import {
  PageHeader,
  PageHeaderAside,
  PageHeaderCrumbs,
  PageHeaderEyebrow,
  PageHeaderNote,
  PageHeaderSaveState,
  PageHeaderStats,
} from './PageHeader.tsx';

describe('PageHeader', () => {
  it('is a banner with the title as the one h1', () => {
    render(<PageHeader title="Rechnungen" />);
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Rechnungen' })).toBeInTheDocument();
  });

  it('shows the path as a list; the current page is marked and has no link', () => {
    render(
      <PageHeader
        title="RE-2044"
        context={
          <PageHeaderCrumbs
            items={[{ label: 'Rechnungen', href: '/rechnungen' }, { label: 'RE-2044' }]}
          />
        }
      />,
    );
    const nav = screen.getByRole('navigation', { name: 'Pfad' });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Rechnungen' })).toHaveAttribute('href', '/rechnungen');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('RE-2044', { selector: 'li' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('link', { name: 'RE-2044' })).not.toBeInTheDocument();
  });

  it('takes a router link per asChild: the label becomes its text, the attributes merge', async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    function RouterLink({ to, children, ...rest }: ComponentProps<'a'> & { to: string }) {
      return (
        <a
          {...rest}
          href={to}
          onClick={(event) => {
            event.preventDefault();
            onNavigate(to);
            rest.onClick?.(event);
          }}
        >
          {children}
        </a>
      );
    }
    render(
      <PageHeaderCrumbs
        items={[
          { label: 'Rechnungen', asChild: true, children: <RouterLink to="/rechnungen" /> },
          { label: 'RE-2044' },
        ]}
      />,
    );
    const link = screen.getByRole('link', { name: 'Rechnungen' });
    expect(link).toHaveAttribute('href', '/rechnungen');
    expect(link.className).toContain('text-muted');
    await user.click(link);
    expect(onNavigate).toHaveBeenCalledWith('/rechnungen');
    expect(screen.getByText('RE-2044', { selector: 'li' })).toHaveAttribute('aria-current', 'page');
  });

  it('puts status, subtitle, stats and an eyebrow into their places', () => {
    render(
      <PageHeader
        title="Übersicht"
        context={<PageHeaderEyebrow>Montag, 14. Juni 2027</PageHeaderEyebrow>}
        status={<span>Offen</span>}
        subtitle={
          <PageHeaderStats items={[{ label: 'Offen', value: '2.230,08 €' }]} aria-label="Summen" />
        }
      />,
    );
    expect(screen.getByText('Montag, 14. Juni 2027')).toBeInTheDocument();
    expect(screen.getByLabelText('Summen')).toHaveTextContent('Offen 2.230,08 €');
  });

  it('reaches crumbs, side action and main action in this order with Tab', async () => {
    const user = userEvent.setup();
    render(
      <PageHeader
        title="Neue Rechnung"
        context={
          <PageHeaderCrumbs items={[{ label: 'Rechnungen', href: '#r' }, { label: 'Neu' }]} />
        }
        aside={
          <PageHeaderAside
            actions={
              <>
                <Button>Vorschau</Button>
                <Button variant="primary">Festschreiben</Button>
              </>
            }
          />
        }
      />,
    );
    await user.tab();
    expect(screen.getByRole('link', { name: 'Rechnungen' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Vorschau' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Festschreiben' })).toHaveFocus();
  });

  it('describes a locked main action by its reason', () => {
    render(
      <PageHeader
        title="Neue Rechnung"
        aside={
          <PageHeaderAside
            actions={
              <Button variant="primary" disabled aria-describedby="why">
                Festschreiben
              </Button>
            }
            note={
              <PageHeaderNote tone="reason" id="why">
                Noch nicht möglich: Es fehlt das <strong>Leistungsdatum</strong>.
              </PageHeaderNote>
            }
          />
        }
      />,
    );
    expect(screen.getByRole('button', { name: 'Festschreiben' })).toHaveAccessibleDescription(
      'Noch nicht möglich: Es fehlt das Leistungsdatum.',
    );
  });

  it('shows a role note as its own line under the head (variant workbench: toolbar, too)', () => {
    render(
      <PageHeader
        variant="workbench"
        title="Zuordnen"
        subtitle={<span>Geschäftskonto</span>}
        toolbar={<ul aria-label="Tastaturkürzel" />}
        note={
          <PageHeaderNote tone="role">
            <strong>Nur lesen</strong> – du kannst hier nichts ändern.
          </PageHeaderNote>
        }
      />,
    );
    expect(screen.getByRole('list', { name: 'Tastaturkürzel' })).toBeInTheDocument();
    expect(screen.getByText(/du kannst hier nichts ändern/)).toBeInTheDocument();
  });

  it('shows the toolbar only in the workbench variant', () => {
    render(<PageHeader title="Rechnungen" toolbar={<span>Leiste</span>} />);
    expect(screen.queryByText('Leiste')).not.toBeInTheDocument();
  });

  it('passes ref, className and native attributes to the header', () => {
    const ref = createRef<HTMLElement>();
    render(<PageHeader ref={ref} title="Titel" className="extra" data-x="1" />);
    expect(ref.current).toBe(screen.getByRole('banner'));
    expect(screen.getByRole('banner')).toHaveClass('extra');
    expect(screen.getByRole('banner')).toHaveAttribute('data-x', '1');
  });
});

describe('PageHeaderSaveState', () => {
  it('is a polite status with a default text for each state', () => {
    const { rerender } = render(<PageHeaderSaveState state="saved" />);
    expect(screen.getByRole('status')).toHaveTextContent('Gespeichert');
    rerender(<PageHeaderSaveState state="saving" />);
    expect(screen.getByRole('status')).toHaveTextContent('Speichert …');
    rerender(
      <PageHeaderSaveState state="saved">Entwurf gespeichert · vor 4 Sek.</PageHeaderSaveState>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Entwurf gespeichert · vor 4 Sek.');
  });

  it('offers a retry link only on error and calls onRetry from the keyboard', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const { rerender } = render(<PageHeaderSaveState state="saved" onRetry={onRetry} />);
    expect(screen.queryByRole('button', { name: 'Erneut versuchen' })).not.toBeInTheDocument();
    rerender(<PageHeaderSaveState state="error" onRetry={onRetry} />);
    expect(screen.getByRole('status')).toHaveTextContent('Nicht gespeichert');
    await user.tab();
    await user.keyboard('{Enter}');
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
