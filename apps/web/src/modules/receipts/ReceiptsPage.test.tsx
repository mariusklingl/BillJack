import { MAX_UPLOAD_BYTES } from '@billjack/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  apiFailure,
  backend,
  draftReceipt,
  emptyDraft,
  ID,
  json,
  renderReceipts,
  summaryOf,
  uploadCalls,
  openReceipt,
} from './receipts-test-kit.tsx';

beforeEach(() => {
  Object.assign(URL, {
    createObjectURL: vi.fn(() => 'blob:test'),
    revokeObjectURL: vi.fn(),
  });
});

const listCalls = (network: ReturnType<typeof backend>) =>
  network.calls
    .filter((call) => call.method === 'GET' && new URL(call.url).pathname === '/api/v1/receipts')
    .map((call) => new URL(call.url).searchParams);

const pdf = (name: string) => new File(['%PDF-1.4'], name, { type: 'application/pdf' });

describe('ReceiptsPage (RCP-01, RCP-02)', { timeout: 20_000 }, () => {
  it('shows tabs with counts and the table with the number as second line', async () => {
    await renderReceipts('/receipts');
    const table = await screen.findByRole('table', { name: 'Belege' });
    expect(within(table).getByText('Cloudhost AG')).toBeInTheDocument();
    expect(within(table).getByText('CH-2027-118')).toBeInTheDocument();
    const tabs = screen.getByRole('tablist', { name: 'Status' });
    expect(within(tabs).getByRole('tab', { name: /Alle/ })).toHaveTextContent('3');
    expect(within(tabs).getByRole('tab', { name: /Entwürfe/ })).toHaveTextContent('1');
    expect(within(tabs).getByRole('tab', { name: /Storniert/ })).toHaveTextContent('1');
  });

  it('shows the sum of the open amounts under the table', async () => {
    await renderReceipts('/receipts');
    const table = await screen.findByRole('table', { name: 'Belege' });
    expect(within(table).getByText('Summe')).toBeInTheDocument();
  });

  it('keeps tab, direction, search and period in the address and reads them after a reload', async () => {
    const network = backend();
    await renderReceipts(
      '/receipts?tab=draft&direction=income&q=Papier&from=2027-06-01&to=2027-06-30',
      network,
    );
    await screen.findByRole('table', { name: 'Belege' });
    const query = listCalls(network)[0];
    expect(query?.get('tab')).toBe('draft');
    expect(query?.get('direction')).toBe('income');
    expect(query?.get('q')).toBe('Papier');
    expect(query?.get('from')).toBe('2027-06-01');
    expect(screen.getByRole('tab', { name: /Entwürfe/, selected: true })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Belege durchsuchen' })).toHaveValue('Papier');
  });

  it('writes a clicked tab into the address', async () => {
    const user = userEvent.setup();
    const network = backend();
    const { router } = await renderReceipts('/receipts', network);
    await screen.findByRole('table', { name: 'Belege' });
    await user.click(screen.getByRole('tab', { name: /Offen/ }));
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ tab: 'open' });
    });
    await waitFor(() => {
      expect(listCalls(network).some((query) => query.get('tab') === 'open')).toBe(true);
    });
  });

  it('opens the editor from a row', async () => {
    const user = userEvent.setup();
    const { router } = await renderReceipts('/receipts');
    const table = await screen.findByRole('table', { name: 'Belege' });
    await user.click(within(table).getByText('Cloudhost AG'));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/receipts/${ID.open}`);
    });
  });

  it('shows the first-run state with the way in and "Ohne Datei erfassen"', async () => {
    await renderReceipts(
      '/receipts',
      backend({
        receipts: [],
        list: () => json({ items: [] }),
        summary: () => json(summaryOf([])),
      }),
    );
    expect(await screen.findByText('Noch keine Belege')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Ohne Datei erfassen' }).length).toBeGreaterThan(
      0,
    );
  });

  it('shows an error with "Erneut versuchen" that loads again', async () => {
    const user = userEvent.setup();
    let fails = true;
    const network = backend({
      list: () => (fails ? apiFailure(500, 'INTERNAL') : json({ items: [] })),
    });
    await renderReceipts('/receipts', network);
    expect(await screen.findByText('Die Belege konnten nicht geladen werden')).toBeInTheDocument();
    fails = false;
    await user.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    await waitFor(() => {
      expect(screen.queryByText('Die Belege konnten nicht geladen werden')).not.toBeInTheDocument();
    });
  });

  it('says so when the search finds nothing', async () => {
    await renderReceipts('/receipts?q=Zebra', backend({ list: () => json({ items: [] }) }));
    expect(await screen.findByText(/Kein Beleg für „Zebra“/)).toBeInTheDocument();
  });

  it('a reader sees the list but no write actions', async () => {
    await renderReceipts('/receipts', backend({ role: 'readonly' }));
    await screen.findByRole('table', { name: 'Belege' });
    expect(screen.queryByRole('button', { name: /Beleg hochladen/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ohne Datei erfassen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Eigenbeleg' })).not.toBeInTheDocument();
  });
});

describe('upload of several files (RCP-01)', { timeout: 20_000 }, () => {
  const dropInto = (files: File[]) => {
    const input = document.querySelector<HTMLInputElement>('input[type="file"][multiple]');
    expect(input).not.toBeNull();
    fireEvent.change(input as HTMLInputElement, { target: { files } });
  };

  it('five files make five calls, never more than three at once', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const network = backend({
      upload: async (_call, index) => {
        await gate;
        return json(
          {
            receipt: {
              ...emptyDraft,
              id: `01939c4e-0000-7000-8000-0000000002${String(index).padStart(2, '0')}`,
            },
            duplicates: [],
          },
          201,
        );
      },
    });
    await renderReceipts('/receipts', network);
    await screen.findByRole('table', { name: 'Belege' });
    dropInto([1, 2, 3, 4, 5].map((n) => pdf(`beleg-${String(n)}.pdf`)));
    await waitFor(() => {
      expect(uploadCalls(network)).toHaveLength(3);
    });
    expect(network.stats.peakUploads).toBe(3);
    release();
    await waitFor(() => {
      expect(uploadCalls(network)).toHaveLength(5);
    });
    expect(network.stats.peakUploads).toBeLessThanOrEqual(3);
  });

  it('refuses a .txt and an oversized file in the browser, the others go on', async () => {
    const network = backend();
    await renderReceipts('/receipts', network);
    await screen.findByRole('table', { name: 'Belege' });
    const huge = pdf('riesig.pdf');
    Object.defineProperty(huge, 'size', { value: MAX_UPLOAD_BYTES + 1 });
    dropInto([
      pdf('gut-1.pdf'),
      new File(['x'], 'notizen.txt', { type: 'text/plain' }),
      huge,
      pdf('gut-2.pdf'),
    ]);
    await waitFor(() => {
      expect(uploadCalls(network)).toHaveLength(2);
    });
    expect(
      uploadCalls(network)
        .flatMap((call) => call.files)
        .sort(),
    ).toEqual(['gut-1.pdf', 'gut-2.pdf']);
    expect(await screen.findByText('notizen.txt')).toBeInTheDocument();
    expect(screen.getByText('riesig.pdf')).toBeInTheDocument();
  });

  it('one failing file does not block the others', async () => {
    const network = backend({
      upload: (_call, index) =>
        index === 2
          ? apiFailure(415, 'UNSUPPORTED_FILE_TYPE')
          : json(
              {
                receipt: {
                  ...emptyDraft,
                  id: `01939c4e-0000-7000-8000-0000000003${String(index).padStart(2, '0')}`,
                },
                duplicates: [],
              },
              201,
            ),
    });
    await renderReceipts('/receipts', network);
    await screen.findByRole('table', { name: 'Belege' });
    dropInto([pdf('a.pdf'), pdf('b.pdf'), pdf('c.pdf')]);
    await waitFor(() => {
      expect(uploadCalls(network)).toHaveLength(3);
    });
    expect(await screen.findByText(/Dieser Dateityp wird nicht angenommen/)).toBeInTheDocument();
  });

  it('R-BEL-02: points to the receipt that already carries the same file', async () => {
    const network = backend({
      upload: () =>
        json(
          {
            receipt: emptyDraft,
            duplicates: [
              {
                receiptId: ID.open,
                reason: 'same_file',
                status: 'open',
                number: 'CH-2027-118',
                counterpartyName: 'Cloudhost AG',
                receiptDate: '2027-06-10',
                grossCents: 4990,
              },
            ],
          },
          201,
        ),
    });
    await renderReceipts('/receipts', network);
    await screen.findByRole('table', { name: 'Belege' });
    dropInto([pdf('a.pdf'), pdf('b.pdf')]);
    const [link] = await screen.findAllByRole('link', { name: /Vorhandenen öffnen/ });
    expect(link).toHaveAttribute('href', `/receipts/${ID.open}`);
  });

  it('a single upload opens its editor', async () => {
    const network = backend({
      upload: () => json({ receipt: draftReceipt, duplicates: [] }, 201),
    });
    const { router } = await renderReceipts('/receipts', network);
    await screen.findByRole('table', { name: 'Belege' });
    dropInto([pdf('einzeln.pdf')]);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/receipts/${draftReceipt.id}`);
    });
  });

  // RCP-13: the shapes below are those of `e-invoice-upload.integration.test.ts` (API).
  const xml = (name: string) =>
    new File(['<rsm:CrossIndustryInvoice/>'], name, { type: 'text/xml' });

  it('RCP-13: the zones take XML; an e-invoice upload shows the hint and the findings', async () => {
    const network = backend({
      upload: (_call, index) =>
        json(
          {
            receipt: {
              ...emptyDraft,
              source: 'e_invoice',
              id: `01939c4e-0000-7000-8000-0000000004${String(index).padStart(2, '0')}`,
            },
            duplicates: [],
            eInvoice: {
              syntax: 'cii',
              embedded: false,
              findings: index === 1 ? ['sums_inconsistent'] : [],
            },
          },
          201,
        ),
    });
    await renderReceipts('/receipts', network);
    await screen.findByRole('table', { name: 'Belege' });
    const input = document.querySelector<HTMLInputElement>('input[type="file"][multiple]');
    expect(input?.accept).toContain('.xml');
    expect(screen.getAllByText(/PDF, JPG, PNG oder E-Rechnung \(XML\)/).length).toBeGreaterThan(0);
    dropInto([xml('xrechnung.xml'), xml('summen.xml')]);
    expect(
      await screen.findByText('xrechnung.xml: Aus der E-Rechnung vorbelegt – bitte prüfen.', {
        exact: false,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('summen.xml: Aus der E-Rechnung vorbelegt – bitte prüfen.', {
        exact: false,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Die Summen der E-Rechnung gehen nicht auf – trage die Beträge selbst ein.'),
    ).toBeInTheDocument();
    expect(uploadCalls(network).flatMap((call) => call.files)).toEqual([
      'xrechnung.xml',
      'summen.xml',
    ]);
  });

  it('RCP-13: an XML that is no e-invoice is refused with its own words (422)', async () => {
    const network = backend({
      upload: () => apiFailure(422, 'RECEIPT_E_INVOICE_UNREADABLE'),
    });
    await renderReceipts('/receipts', network);
    await screen.findByRole('table', { name: 'Belege' });
    dropInto([xml('daten.xml'), xml('mehr.xml')]);
    expect(
      (await screen.findAllByText(/Die XML-Datei ist keine E-Rechnung, die BillJack lesen kann/))
        .length,
    ).toBeGreaterThan(0);
  });

  it('RCP-13: a single e-invoice opens its editor, which shows the hint and the findings', async () => {
    const network = backend({
      upload: () =>
        json(
          {
            receipt: { ...draftReceipt, source: 'e_invoice' },
            duplicates: [],
            eInvoice: { syntax: 'ubl', embedded: true, findings: ['reverse_charge'] },
          },
          201,
        ),
    });
    const { router } = await renderReceipts('/receipts', network);
    await screen.findByRole('table', { name: 'Belege' });
    dropInto([pdf('hybrid.pdf')]);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/receipts/${draftReceipt.id}`);
    });
    expect(
      await screen.findByText('Aus der E-Rechnung vorbelegt – bitte prüfen.', { exact: false }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Steuerschuldnerschaft des Leistungsempfängers – prüfe § 13b.'),
    ).toBeInTheDocument();
  });

  it('several uploads leave the list on "Entwürfe"', async () => {
    const { router } = await renderReceipts('/receipts', backend());
    await screen.findByRole('table', { name: 'Belege' });
    dropInto([pdf('a.pdf'), pdf('b.pdf')]);
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ tab: 'draft' });
    });
    expect(router.state.location.pathname).toBe('/receipts');
  });
});

describe('"Ohne Datei erfassen" and the open sums', { timeout: 20_000 }, () => {
  it('creates a draft without a file and opens it', async () => {
    const user = userEvent.setup();
    const network = backend();
    const { router } = await renderReceipts('/receipts', network);
    await screen.findByRole('table', { name: 'Belege' });
    await user.click(
      screen.getAllByRole('button', { name: 'Ohne Datei erfassen' })[0] as HTMLElement,
    );
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/receipts/${ID.created}`);
    });
    const post = network.calls.find(
      (call) => call.method === 'POST' && new URL(call.url).pathname === '/api/v1/receipts',
    );
    expect(post?.body).toMatchObject({ source: 'manual', direction: 'expense' });
    void openReceipt;
  });
});
