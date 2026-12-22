import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  apiFailure,
  backend,
  cancelledReceipt,
  draftReceipt,
  ID,
  openReceipt,
  putCalls,
  renderReceipts,
} from './receipts-test-kit.tsx';

const revoke = vi.fn();

beforeEach(() => {
  revoke.mockClear();
  Object.assign(URL, {
    createObjectURL: vi.fn(() => 'blob:test'),
    revokeObjectURL: revoke,
  });
});

const cancelRequests = (network: ReturnType<typeof backend>) =>
  network.calls.filter((call) => call.url.endsWith('/cancel'));

describe('finalized receipt (R-BEL-03)', { timeout: 20_000 }, () => {
  it('shows everything read-only: no editable field, no save request', async () => {
    const network = backend({ receipts: [openReceipt] });
    await renderReceipts(`/receipts/${ID.open}`, network);
    expect(await screen.findByText(/Unveränderlich/)).toBeInTheDocument();
    expect(screen.getAllByText('Cloudhost AG').length).toBeGreaterThan(0);
    expect(screen.getAllByText('CH-2027-118').length).toBeGreaterThan(0);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Festschreiben/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Zahlung zuordnen/ })).not.toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(putCalls(network)).toHaveLength(0);
  });

  it('offers the download of the stored file', async () => {
    await renderReceipts(`/receipts/${ID.open}`, backend({ receipts: [openReceipt] }));
    const link = await screen.findByRole('link', { name: /Datei herunterladen/ });
    expect(link).toHaveAttribute('href', `/api/v1/receipts/${ID.open}/file?download=1`);
  });

  it('R-KU-09: shows the § 13b values of a finalized receipt', async () => {
    const withReverseCharge = {
      ...openReceipt,
      reverseCharge: 'eu' as const,
      reverseChargeResult: { baseCents: 4990, taxCents: 948, period: '2027-Q2' },
    };
    await renderReceipts(`/receipts/${ID.open}`, backend({ receipts: [withReverseCharge] }));
    expect(await screen.findByText(/9,48 € auf 49,90 € · Q2\/2027/)).toBeInTheDocument();
  });

  it('R-KU-09/R-BEL-05: a provisional § 13b result says so, with what was assumed, and the rate', async () => {
    const provisional = {
      ...openReceipt,
      original: { amountCents: 10_000, currency: 'USD' },
      exchangeRate: '1.086957',
      exchangeRateSource: 'estimated' as const,
      reverseCharge: 'third_country' as const,
      reverseChargeResult: {
        baseCents: 9200,
        taxCents: 1748,
        period: '2027-Q2',
        assumptions: ['exchange_rate_estimated' as const],
      },
    };
    await renderReceipts(`/receipts/${ID.open}`, backend({ receipts: [provisional] }));
    expect(
      await screen.findByText(/vorläufig \(geschätzter Kurs\): 17,48 € auf 92,00 € · Q2\/2027/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Monatsdurchschnittskurs des Bundesfinanzministeriums/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/1 € = 1,086957 USD \(geschätzt aus deinem Euro-Betrag\)/),
    ).toBeInTheDocument();
  });

  it('a reader sees no cancel action', async () => {
    await renderReceipts(
      `/receipts/${ID.open}`,
      backend({ receipts: [openReceipt], role: 'readonly' }),
    );
    await screen.findByText(/Unveränderlich/);
    expect(screen.queryByRole('button', { name: /Stornieren/ })).not.toBeInTheDocument();
  });
});

describe('cancelling (R-BEL-03)', { timeout: 20_000 }, () => {
  const openDialog = async (network: ReturnType<typeof backend>) => {
    const user = userEvent.setup();
    const { router } = await renderReceipts(`/receipts/${ID.open}`, network);
    const trigger = await screen.findByRole('button', { name: /Stornieren/ });
    await user.click(trigger);
    const dialog = await screen.findByRole('alertdialog');
    return { user, dialog, router, trigger };
  };

  it('gives the focus back to "Stornieren …" when the dialog is closed', async () => {
    const network = backend({ receipts: [openReceipt] });
    const { user, dialog, trigger } = await openDialog(network);
    await user.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
    expect(cancelRequests(network)).toHaveLength(0);
  });

  it('requires a reason and sends nothing without it', async () => {
    const network = backend({ receipts: [openReceipt] });
    const { user, dialog } = await openDialog(network);
    await user.click(within(dialog).getByRole('button', { name: 'Stornieren' }));
    expect(await within(dialog).findByText('Gib einen Grund an.')).toBeInTheDocument();
    expect(cancelRequests(network)).toHaveLength(0);
  });

  it('cancels with the reason and stays on the cancelled receipt', async () => {
    const network = backend({ receipts: [openReceipt] });
    const { user, dialog, router } = await openDialog(network);
    await user.type(within(dialog).getByRole('textbox', { name: /Grund/ }), 'Doppelt erfasst');
    await user.click(within(dialog).getByRole('button', { name: 'Stornieren' }));
    await waitFor(() => {
      expect(cancelRequests(network)).toHaveLength(1);
    });
    expect(cancelRequests(network)[0]?.body).toEqual({ reason: 'Doppelt erfasst', reenter: false });
    expect(await screen.findByText(/Storniert am .* Grund: Doppelt erfasst/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/receipts/${ID.open}`);
  });

  it('"danach neu erfassen" lands on the new draft', async () => {
    const network = backend({ receipts: [openReceipt] });
    const { user, dialog, router } = await openDialog(network);
    await user.type(within(dialog).getByRole('textbox', { name: /Grund/ }), 'Falscher Betrag');
    await user.click(within(dialog).getByRole('checkbox', { name: /Danach neu erfassen/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Stornieren' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/receipts/${ID.reentered}`);
    });
    expect(cancelRequests(network)[0]?.body).toMatchObject({ reenter: true });
    expect(await screen.findByText(/ersetzt einen stornierten/)).toBeInTheDocument();
  });

  it('RECEIPT_HAS_PAYMENTS explains that the allocation must be released first', async () => {
    const network = backend({
      receipts: [openReceipt],
      cancel: () => apiFailure(409, 'RECEIPT_HAS_PAYMENTS'),
    });
    const { user, dialog } = await openDialog(network);
    await user.type(within(dialog).getByRole('textbox', { name: /Grund/ }), 'Irrtum');
    await user.click(within(dialog).getByRole('button', { name: 'Stornieren' }));
    expect(await within(dialog).findByText(/Löse zuerst die Zuordnung/)).toBeInTheDocument();
  });

  it('shows a cancelled receipt with its reason and no cancel action', async () => {
    await renderReceipts(`/receipts/${ID.cancelled}`, backend({ receipts: [cancelledReceipt] }));
    expect(await screen.findByText(/Grund: Falscher Betrag erfasst/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Stornieren/ })).not.toBeInTheDocument();
  });
});

describe('file preview (R-BEL-02, security)', { timeout: 20_000 }, () => {
  it('shows a PDF in a frame from an object URL – never the API address, never an object', async () => {
    await renderReceipts(`/receipts/${ID.draft}`, backend({ receipts: [draftReceipt] }));
    await screen.findByRole('textbox', { name: /Gegenseite/ });
    const frame = await waitFor(() => {
      const found = document.querySelector('iframe');
      expect(found).not.toBeNull();
      return found as HTMLIFrameElement;
    });
    // No `sandbox`: browsers show nothing for a PDF in a sandboxed frame. The protection is the
    // fixed type of the Blob (`use-file-url.ts`): the bytes can only be read as a PDF.
    expect(frame.hasAttribute('sandbox')).toBe(false);
    expect(frame.getAttribute('src')).toBe('blob:test');
    expect(document.querySelector('object, embed')).toBeNull();
  });

  it('shows an image as <img> from an object URL', async () => {
    const image = {
      ...draftReceipt,
      file: { ...draftReceipt.file!, name: 'quittung.png', mime: 'image/png' },
    };
    await renderReceipts(
      `/receipts/${ID.draft}`,
      backend({
        receipts: [image],
        file: () =>
          new Response(new Blob(['x'], { type: 'image/png' }), {
            headers: { 'Content-Type': 'image/png' },
          }),
      }),
    );
    await waitFor(() => {
      expect(document.querySelector('img[src="blob:test"]')).not.toBeNull();
    });
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('releases the object URL when the page is left', async () => {
    const user = userEvent.setup();
    const { router } = await renderReceipts(
      `/receipts/${ID.draft}`,
      backend({ receipts: [draftReceipt] }),
    );
    await waitFor(() => {
      expect(document.querySelector('iframe')).not.toBeNull();
    });
    await user.click(await screen.findByRole('link', { name: 'Belege' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/receipts');
    });
    expect(revoke).toHaveBeenCalledWith('blob:test');
  });

  it('shows a file name with markup as plain text', async () => {
    const name = '<img src=x onerror=alert(1)>.pdf';
    const hostile = { ...draftReceipt, file: { ...draftReceipt.file!, name } };
    await renderReceipts(`/receipts/${ID.draft}`, backend({ receipts: [hostile] }));
    await screen.findByRole('textbox', { name: /Gegenseite/ });
    await waitFor(() => {
      expect(document.querySelector('iframe')).not.toBeNull();
    });
    expect(document.querySelector('img[src="x"]')).toBeNull();
    expect(document.body.textContent).toContain(name);
  });

  it('tells that only the preview is missing when the file cannot be loaded', async () => {
    await renderReceipts(
      `/receipts/${ID.draft}`,
      backend({ receipts: [draftReceipt], file: () => apiFailure(500, 'INTERNAL') }),
    );
    expect(await screen.findByText(/nur die Vorschau fehlt/)).toBeInTheDocument();
  });
});
