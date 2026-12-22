import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { DocumentViewer } from './index.ts';

describe('DocumentViewer', () => {
  it('is a section named after the document with a toolbar and the page', () => {
    render(
      <DocumentViewer label="Rechnung RE-2044" fileName="RE-2044.pdf" pageCount={2}>
        <p>Blatt</p>
      </DocumentViewer>,
    );
    expect(screen.getByRole('region', { name: 'Rechnung RE-2044' })).toBeInTheDocument();
    expect(screen.getByRole('toolbar', { name: 'Dokumentwerkzeuge' })).toBeInTheDocument();
    expect(screen.getByText('RE-2044.pdf')).toBeInTheDocument();
    expect(screen.getByText('Seite 1 von 2')).toBeInTheDocument();
    expect(screen.getByText('Blatt')).toBeInTheDocument();
  });

  it('disables the arrow of the first and the last page', () => {
    const { rerender } = render(<DocumentViewer label="x" pageCount={3} />);
    expect(screen.getByRole('button', { name: 'Vorige Seite' })).toBeDisabled();
    rerender(<DocumentViewer label="x" page={3} pageCount={3} />);
    expect(screen.getByRole('button', { name: 'Nächste Seite' })).toBeDisabled();
  });

  it('live with a file name shows the name: a finalized document is no preview', () => {
    render(<DocumentViewer label="Rechnung" kind="live" fileName="Rechnung RE-1001.pdf" />);
    expect(screen.getByText('Rechnung RE-1001.pdf')).toBeInTheDocument();
    expect(screen.queryByText('Live-Vorschau')).not.toBeInTheDocument();
  });

  it('live has no zoom and no download and says so', () => {
    render(<DocumentViewer label="Vorschau" kind="live" onDownload={() => undefined} />);
    expect(screen.getByText('Live-Vorschau')).toBeInTheDocument();
    expect(screen.getByText('A4 · Seite 1 von 1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Vergrößern' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Herunterladen' })).not.toBeInTheDocument();
  });

  it('reports zoom and download from the toolbar and from + − 0', async () => {
    const onZoomChange = vi.fn();
    const onDownload = vi.fn();
    const user = userEvent.setup();
    render(
      <DocumentViewer label="x" zoom={100} onZoomChange={onZoomChange} onDownload={onDownload} />,
    );
    await user.click(screen.getByRole('button', { name: 'Vergrößern' }));
    expect(onZoomChange).toHaveBeenLastCalledWith(125);
    await user.click(screen.getByRole('button', { name: 'Verkleinern' }));
    expect(onZoomChange).toHaveBeenLastCalledWith(75);
    await user.click(screen.getByRole('button', { name: 'Herunterladen' }));
    expect(onDownload).toHaveBeenCalledTimes(1);
    screen.getByRole('button', { name: 'Vergrößern' }).focus();
    await user.keyboard('0');
    expect(onZoomChange).toHaveBeenLastCalledWith('fit');
  });

  it('loading: busy, one status, skeleton instead of the page', () => {
    render(
      <DocumentViewer label="x" state="loading">
        <p>Blatt</p>
      </DocumentViewer>,
    );
    expect(screen.getByRole('region', { name: 'x' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
    expect(screen.queryByText('Blatt')).not.toBeInTheDocument();
  });

  it('error: alert with reload and download, says what still works', async () => {
    const onRetry = vi.fn();
    const user = userEvent.setup();
    render(
      <DocumentViewer label="x" state="error" onRetry={onRetry} onDownload={() => undefined} />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Die Datei ist da, nur die Vorschau fehlt.',
    );
    await user.click(screen.getByRole('button', { name: 'Erneut laden' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Herunterladen' })).toBeInTheDocument();
  });

  it('empty: names what belongs in and renders the slot', () => {
    render(
      <DocumentViewer
        label="x"
        state="empty"
        emptySlot={<button type="button">Datei wählen</button>}
      />,
    );
    expect(screen.getByText('Noch kein Beleg')).toBeInTheDocument();
    expect(screen.getByText(/PDF, JPG oder PNG/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Datei wählen' })).toBeInTheDocument();
  });

  it('passes ref, className and native attributes', () => {
    const ref = createRef<HTMLElement>();
    render(<DocumentViewer ref={ref} label="x" className="extra" data-x="1" />);
    expect(ref.current).toHaveClass('extra');
    expect(ref.current).toHaveAttribute('data-x', '1');
  });
});
