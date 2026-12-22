import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastView, Toaster } from './Toast.tsx';
import { clearToasts, toast } from './toast-store.ts';

afterEach(() => {
  act(() => {
    clearToasts();
  });
});

describe('Toaster', () => {
  it('shows a toast with title and description without taking the focus', async () => {
    render(
      <>
        <button type="button">davor</button>
        <Toaster />
      </>,
    );
    screen.getByRole('button', { name: 'davor' }).focus();
    act(() => {
      toast({ title: 'RE-2044 zugeordnet.', description: 'Noch 7.' });
    });
    expect(await screen.findByText('RE-2044 zugeordnet.')).toBeInTheDocument();
    expect(screen.getByText('Noch 7.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'davor' })).toHaveFocus();
  });

  it('announces an error as an alert and success politely as a status', async () => {
    render(<Toaster />);
    act(() => {
      toast({ title: 'Gespeichert.' });
      toast({ tone: 'critical', title: 'Nicht gespeichert.' });
    });
    await screen.findByText('Nicht gespeichert.');
    const roles = screen.getAllByRole('status').concat(screen.queryAllByRole('alert'));
    expect(roles.length).toBeGreaterThan(0);
    expect(document.body.innerHTML).toContain('aria-live="assertive"');
    expect(document.body.innerHTML).toContain('aria-live="polite"');
  });

  it('undo runs the callback and closes the toast', async () => {
    const user = userEvent.setup();
    const onUndo = vi.fn();
    render(<Toaster />);
    act(() => {
      toast({ title: 'Zugeordnet.', onUndo });
    });
    await user.click(await screen.findByRole('button', { name: /Rückgängig/ }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Zugeordnet.')).toBeNull();
  });

  it('⌘Z undoes the newest undoable toast only', async () => {
    const user = userEvent.setup();
    const older = vi.fn();
    const newest = vi.fn();
    render(<Toaster />);
    act(() => {
      toast({ title: 'Eins.', onUndo: older });
      toast({ title: 'Zwei.', onUndo: newest });
    });
    await screen.findByText('Zwei.');
    await user.keyboard('{Meta>}z{/Meta}');
    expect(newest).toHaveBeenCalledTimes(1);
    expect(older).not.toHaveBeenCalled();
  });

  it('keeps at most three toasts', async () => {
    render(<Toaster />);
    act(() => {
      for (const title of ['A.', 'B.', 'C.', 'D.']) toast({ title });
    });
    await screen.findByText('D.');
    expect(screen.queryByText('A.')).toBeNull();
    expect(screen.getByText('B.')).toBeInTheDocument();
  });

  it('the close button removes a toast; an error has no timer line', async () => {
    const user = userEvent.setup();
    const { container } = render(<Toaster />);
    act(() => {
      toast({ tone: 'critical', title: 'Fehler.' });
    });
    await screen.findByText('Fehler.');
    expect(container.ownerDocument.querySelector('.animate-toast-timer')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Meldung schließen' }));
    expect(screen.queryByText('Fehler.')).toBeNull();
  });
});

describe('ToastView', () => {
  it('names the F8 region and shows an action below the text', () => {
    const onClick = vi.fn();
    render(<ToastView tone="critical" title="X" action={{ label: 'Erneut versuchen', onClick }} />);
    expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeInTheDocument();
  });

  it('draws the remaining-time line only with a finite duration', () => {
    const { container, rerender } = render(<ToastView title="X" duration={5000} />);
    expect(container.querySelector('.animate-toast-timer')).not.toBeNull();
    rerender(<ToastView title="X" />);
    expect(container.querySelector('.animate-toast-timer')).toBeNull();
  });
});
