import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CodeActions, CodeBox, CodeGrid, CodeHint, CodeKey, CodeQr } from './CodeBox.tsx';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const CODES = [{ value: 'K7QM4-XDP9T' }, { value: 'T2VR9-HNA3B', used: true }];

describe('CodeBox', () => {
  it('is a region named by its heading, with the meta text', () => {
    render(
      <CodeBox title="Wiederherstellungscodes" meta="10 Codes · je einmal nutzbar">
        <CodeHint>Bewahre die Codes getrennt vom Passwort auf.</CodeHint>
      </CodeBox>,
    );
    expect(screen.getByRole('region', { name: 'Wiederherstellungscodes' })).toBeInTheDocument();
    expect(screen.getByText('10 Codes · je einmal nutzbar')).toBeInTheDocument();
  });

  it('lists the codes as a named list; a used code says so for screen readers', () => {
    render(<CodeGrid label="Wiederherstellungscodes" codes={CODES} />);
    const list = screen.getByRole('list', { name: 'Wiederherstellungscodes' });
    expect(list.querySelectorAll('li')).toHaveLength(2);
    expect(screen.getByText('K7QM4-XDP9T')).toBeInTheDocument();
    expect(screen.getByText(/T2VR9-HNA3B/)).toHaveClass('line-through');
    expect(screen.getByText('(benutzt)')).toBeInTheDocument();
  });

  it('shows the key in groups of four and names it', () => {
    render(<CodeKey label="Einrichtungs-Schlüssel" value="JBSWY3DPEHPK3PXP" />);
    const key = screen.getByLabelText('Einrichtungs-Schlüssel');
    expect([...key.children].map((child) => child.textContent)).toEqual([
      'JBSW',
      'Y3DP',
      'EHPK',
      '3PXP',
    ]);
  });

  it('draws the QR code as a named picture and does not print its content', () => {
    const secretUri = 'otpauth://totp/BillJack:jana?secret=JBSWY3DPEHPK3PXP';
    const { container } = render(
      <CodeQr value={secretUri} label="QR-Code für die Authenticator-App">
        <CodeHint>Scannen geht nicht?</CodeHint>
      </CodeQr>,
    );
    expect(
      screen.getByRole('img', { name: 'QR-Code für die Authenticator-App' }),
    ).toBeInTheDocument();
    expect(container.textContent).not.toContain('JBSWY3DPEHPK3PXP');
    expect(screen.getByText('Scannen geht nicht?')).toBeInTheDocument();
  });

  it('copies the text, says "Kopiert" for two seconds and then no more', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // userEvent installs its own clipboard; spy on it after set-up.
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    render(<CodeActions copyText="K7QM4-XDP9T" copyLabel="Alle kopieren" />);
    await user.click(screen.getByRole('button', { name: 'Alle kopieren' }));
    expect(writeText).toHaveBeenCalledWith('K7QM4-XDP9T');
    expect(await screen.findByRole('status')).toHaveTextContent('Kopiert');
    vi.advanceTimersByTime(2100);
    await waitFor(() => {
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
    });
  });

  it('reports a refused clipboard and does not claim success', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    const onCopyFailed = vi.fn();
    render(<CodeActions copyText="x" onCopyFailed={onCopyFailed} />);
    await user.click(screen.getByRole('button', { name: 'Kopieren' }));
    await waitFor(() => {
      expect(onCopyFailed).toHaveBeenCalledOnce();
    });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('builds the text file in the browser', async () => {
    const createObjectURL = vi.fn(() => 'blob:x');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const user = userEvent.setup();
    render(<CodeActions downloadText="a\nb" downloadName="codes.txt" />);
    await user.click(screen.getByRole('button', { name: 'Als Textdatei herunterladen' }));
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:x');
    click.mockRestore();
  });

  it('passes ref and className to the frame', () => {
    const ref = createRef<HTMLElement>();
    render(<CodeBox ref={ref} title="T" className="w-label" />);
    expect(ref.current).toBe(screen.getByRole('region'));
    expect(ref.current).toHaveClass('w-label');
  });
});
