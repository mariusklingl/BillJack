import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { formatBytes } from './files.ts';
import { UploadZone, type UploadFile } from './UploadZone.tsx';

const pdf = (name = 'beleg.pdf', size = 1000) =>
  new File([new Uint8Array(size)], name, { type: 'application/pdf' });

describe('formatBytes', () => {
  it('writes sizes in German', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(184_000)).toBe('184 KB');
    expect(formatBytes(1_200_000)).toBe('1,2 MB');
    expect(formatBytes(24_600_000)).toBe('24,6 MB');
  });
});

describe('UploadZone', () => {
  it('shows the prompt, the rule and the shortcut; "auswählen" is a real button', () => {
    render(<UploadZone shortcut="B" />);
    expect(screen.getByRole('button', { name: 'auswählen' })).toBeInTheDocument();
    expect(screen.getByText('Beleg hierher ziehen oder', { exact: false })).toBeInTheDocument();
    expect(
      screen.getByText('PDF, JPG oder PNG, höchstens 20 MB', { exact: false }),
    ).toBeInTheDocument();
    expect(screen.getByText('B')).toBeInTheDocument();
  });

  it('the picker is reachable by keyboard and the hidden input accepts the right types', async () => {
    const user = userEvent.setup();
    const { container } = render(<UploadZone />);
    await user.tab();
    expect(screen.getByRole('button', { name: 'auswählen' })).toHaveFocus();
    const input = container.querySelector('input[type="file"]');
    expect(input).toHaveAttribute('accept', expect.stringContaining('application/pdf'));
    expect(input).toHaveAttribute('multiple');
  });

  it('compact takes one file', () => {
    const { container } = render(<UploadZone variant="compact" />);
    expect(container.querySelector('input[type="file"]')).not.toHaveAttribute('multiple');
  });

  it('hands accepted files on and refuses wrong type and size with a reason', async () => {
    const onFiles = vi.fn();
    const { container } = render(<UploadZone onFiles={onFiles} maxSize={5000} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const ok = pdf('ok.pdf', 100);
    const big = pdf('big.pdf', 9000);
    const exe = new File(['x'], 'virus.exe', { type: 'application/x-msdownload' });
    fireEvent.change(input, { target: { files: [ok, big, exe] } });
    await vi.waitFor(() => {
      expect(onFiles).toHaveBeenCalled();
    });
    const [accepted, rejected] = onFiles.mock.calls[0] as [
      File[],
      { file: File; reason: string }[],
    ];
    expect(accepted).toEqual([ok]);
    expect(rejected.map((r) => r.file.name).sort()).toEqual(['big.pdf', 'virus.exe']);
    expect(rejected.find((r) => r.file.name === 'big.pdf')?.reason).toBe(
      'Die Datei ist größer als 5 KB. Verkleinere den Scan oder teile ihn auf.',
    );
    expect(rejected.find((r) => r.file.name === 'virus.exe')?.reason).toContain(
      'PDF, JPG oder PNG',
    );
  });

  it('the dragover state names the number of files', () => {
    render(<UploadZone dragover dragCount={2} />);
    expect(screen.getByText('Loslassen, um 2 Dateien hochzuladen')).toBeInTheDocument();
    render(<UploadZone dragover dragCount={1} data-testid="one" />);
    expect(screen.getByText('Loslassen, um 1 Datei hochzuladen')).toBeInTheDocument();
  });

  it('disabled: the picker is off and the reason stays as title', () => {
    render(<UploadZone disabled title="Der Juni 2027 ist abgeschlossen" data-testid="z" />);
    expect(screen.getByRole('button', { name: 'auswählen' })).toBeDisabled();
    expect(screen.getByTestId('z')).toHaveAttribute('title', 'Der Juni 2027 ist abgeschlossen');
    expect(screen.getByTestId('z')).toHaveAttribute('aria-disabled', 'true');
  });

  describe('file list', () => {
    const FILES: UploadFile[] = [
      { id: 'a', name: 'cloudhost.pdf', size: 184_000, state: 'uploading', progress: 62 },
      {
        id: 'b',
        name: 'pixelsoft.png',
        size: 1_200_000,
        state: 'done',
        reason: 'als Beleg angelegt',
      },
      {
        id: 'c',
        name: 'scan.pdf',
        size: 24_600_000,
        state: 'rejected',
        reason: 'Die Datei ist größer als 20 MB.',
      },
    ];

    it('shows uploading with a progressbar, done with a badge, rejected with reason', () => {
      render(<UploadZone files={FILES} />);
      expect(screen.getByRole('list', { name: 'Dateien' })).toBeInTheDocument();
      expect(screen.getByText(/184 KB · wird hochgeladen · 62 %/)).toBeInTheDocument();
      expect(screen.getByRole('progressbar', { name: 'wird hochgeladen' })).toHaveAttribute(
        'aria-valuenow',
        '62',
      );
      expect(screen.getByText('Hochgeladen')).toBeInTheDocument();
      expect(screen.getByText('1,2 MB · als Beleg angelegt')).toBeInTheDocument();
      expect(screen.getByText('Abgelehnt')).toBeInTheDocument();
      expect(screen.getByText('Die Datei ist größer als 20 MB.')).toHaveClass(
        'text-status-critical',
      );
    });

    it('cancel and remove buttons name their file', async () => {
      const user = userEvent.setup();
      const onRemove = vi.fn();
      render(<UploadZone files={FILES} onRemove={onRemove} />);
      await user.click(screen.getByRole('button', { name: 'Abbrechen: cloudhost.pdf' }));
      expect(onRemove).toHaveBeenCalledWith('a');
      expect(screen.getByRole('button', { name: 'Entfernen: pixelsoft.png' })).toBeInTheDocument();
    });
  });

  it('page: hidden at rest, a status while dragging, over the page', () => {
    const { container, rerender } = render(<UploadZone variant="page" data-testid="p" />);
    expect(screen.getByTestId('p')).toHaveAttribute('aria-hidden', 'true');
    expect(container.querySelector('[role="status"]')).toBeNull();
    rerender(<UploadZone variant="page" dragover dragCount={3} data-testid="p" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loslassen, um 3 Dateien hochzuladen');
    expect(screen.getByRole('status')).toHaveAttribute('data-dragover', 'true');
  });

  it('passes ref and className', () => {
    const ref = createRef<HTMLDivElement>();
    render(<UploadZone ref={ref} className="mt-2" data-testid="z" />);
    expect(ref.current).toBe(screen.getByTestId('z'));
    expect(ref.current).toHaveClass('mt-2');
  });
});
