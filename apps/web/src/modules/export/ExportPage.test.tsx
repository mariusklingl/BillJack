// Einstellungen › Export with a stateful fake server (answers in the shape of the contract,
// everything invented): the full export is the owner's, a year export is anybody's, the list shows
// the state of each archive, and the download goes through the one-time address.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settingsSections } from '../settings/public.ts';
import { exportModule } from './module.ts';
import { ExportPage } from './ExportPage.tsx';
import { apiError, job, renderWithExport } from './export-test-kit.tsx';

const writes = <Call extends { method: string }>(calls: Call[]) =>
  calls.filter((call) => call.method !== 'GET');

describe('export module', () => {
  it('has the page /settings/export and the entry "Export" in the settings navigation', () => {
    expect(exportModule.routes.map((route) => route.path)).toEqual(['/settings/export']);
    const section = settingsSections.find((entry) => entry.id === 'export');
    expect(section?.href).toBe('/settings/export');
    expect(section?.permission).toBeUndefined();
  });
});

describe('ExportPage', () => {
  it('SET-12: the owner starts the full export', async () => {
    const { calls } = renderWithExport(<ExportPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Gesamtexport erstellen/ }));
    expect(await screen.findByText('Export gestartet')).toBeInTheDocument();
    expect(writes(calls).map((call) => `${call.method} ${new URL(call.url).pathname}`)).toEqual([
      'POST /api/v1/export/full',
    ]);
    // The new archive shows up in the list as waiting.
    expect(await screen.findByText('Wartet')).toBeInTheDocument();
  });

  it('SET-12: a member sees why there is no button for the full export, and can start a year', async () => {
    const { calls } = renderWithExport(<ExportPage />, { role: 'member' });
    expect(
      await screen.findByText(
        'Den Gesamtexport darf nur die Eigentümerin oder der Eigentümer anstoßen.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Gesamtexport erstellen/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /Jahresexport erstellen/ }));
    await waitFor(() => {
      expect(writes(calls)).toHaveLength(1);
    });
    const [call] = writes(calls);
    expect(new URL(call?.url ?? '').pathname).toBe('/api/v1/export/tax-year');
    expect(call?.body).toEqual({ year: new Date().getFullYear() - 1 });
  });

  it('SET-12: says it when a job of that kind runs already', async () => {
    renderWithExport(<ExportPage />, {
      overrides: { 'POST /full': () => apiError(409, 'EXPORT_ALREADY_RUNNING') },
    });
    await userEvent.click(await screen.findByRole('button', { name: /Gesamtexport erstellen/ }));
    expect(await screen.findByText('Läuft schon')).toBeInTheDocument();
  });

  it('SET-12: lists the state of every archive – done, downloaded, expired, failed', async () => {
    renderWithExport(<ExportPage />, {
      jobs: [
        job({ year: 2026 }),
        job({ year: 2025, downloadedAt: '2027-03-05T10:00:00.000Z' }),
        job({ year: 2024, expiresAt: '2000-01-01T00:00:00.000Z' }),
        job({
          kind: 'full',
          year: null,
          status: 'failed',
          failure: 'build_failed',
          sizeBytes: null,
          sha256: null,
        }),
      ],
    });
    const table = await screen.findByRole('table', { name: 'Exporte' });
    expect(within(table).getByText('Steuerberatung 2026')).toBeInTheDocument();
    expect(within(table).getByText('Fertig')).toBeInTheDocument();
    expect(within(table).getByText('Heruntergeladen')).toBeInTheDocument();
    expect(within(table).getByText('Abgelaufen')).toBeInTheDocument();
    expect(within(table).getByText('Fehlgeschlagen')).toBeInTheDocument();
    expect(
      within(table).getByText(
        'Das Archiv konnte nicht gebaut werden. Starte den Export noch einmal.',
      ),
    ).toBeInTheDocument();
    // Only the finished, not yet fetched, not expired one has a button.
    expect(within(table).getAllByRole('button', { name: /Herunterladen/ })).toHaveLength(1);
  });
});

describe('download', () => {
  const click = vi.fn();
  beforeEach(() => {
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(click);
  });
  afterEach(() => {
    click.mockReset();
    vi.restoreAllMocks();
  });

  it('SET-12: asks for an address, then fetches the archive once and hands it to the browser', async () => {
    const { calls } = renderWithExport(<ExportPage />, { jobs: [job()] });
    await userEvent.click(await screen.findByRole('button', { name: /Herunterladen/ }));
    await waitFor(() => {
      expect(click).toHaveBeenCalledTimes(1);
    });
    expect(writes(calls).map((call) => `${call.method} ${new URL(call.url).pathname}`)).toEqual([
      expect.stringMatching(/^POST \/api\/v1\/export\/jobs\/[^/]+\/ticket$/),
      `POST /api/v1/export/download/${'t'.repeat(43)}`,
    ]);
  });

  it('SET-12: an address that does not work is said in words, nothing is saved', async () => {
    renderWithExport(<ExportPage />, {
      jobs: [job()],
      overrides: {
        [`POST /download/${'t'.repeat(43)}`]: () => apiError(404, 'EXPORT_TICKET_INVALID'),
      },
    });
    await userEvent.click(await screen.findByRole('button', { name: /Herunterladen/ }));
    expect(await screen.findByText('Download nicht möglich')).toBeInTheDocument();
    expect(click).not.toHaveBeenCalled();
  });
});
