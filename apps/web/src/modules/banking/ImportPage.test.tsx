import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  apiFailure,
  backend,
  bankImport,
  business,
  camtAccount,
  camtPreview,
  cash,
  ID,
  json,
  renderBank,
} from './bank-test-kit.tsx';

const csv = () =>
  new File(['Booking Date,Value Date\n'], 'umsaetze-maerz.csv', { type: 'text/csv' });

async function chooseFile(file: File) {
  const input = document.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) throw new Error('no file input');
  fireEvent.change(input, { target: { files: [file] } });
  await screen.findByText('umsaetze-maerz.csv', { selector: 'span' });
}

const importCalls = (network: ReturnType<typeof backend>) =>
  network.calls.filter(
    (call) =>
      call.method === 'POST' && new URL(call.url).pathname.startsWith('/api/v1/bank/imports'),
  );

describe('ImportPage', () => {
  it('walks from the file to the preview and the result (R-BANK-04)', async () => {
    const user = userEvent.setup();
    const network = backend();
    await renderBank(`/bank/import?account=${ID.business}`, network);
    expect(
      await screen.findByRole('heading', { name: 'Kontoauszug importieren' }),
    ).toBeInTheDocument();
    // Steps and the history of this account.
    expect(screen.getByText('1 Datei wählen')).toBeInTheDocument();
    expect(await screen.findByText('umsaetze-maerz.csv')).toBeInTheDocument();

    await chooseFile(csv());
    await user.click(screen.getByRole('button', { name: 'Vorschau anzeigen' }));
    // The preview writes nothing: one POST so far, to the preview route.
    expect(await screen.findByText('Bereits vorhanden')).toBeInTheDocument();
    expect(importCalls(network).map((call) => new URL(call.url).pathname)).toEqual([
      '/api/v1/bank/imports/preview',
    ]);
    const stats = screen.getByRole('group');
    expect(within(stats).getByText('4')).toBeInTheDocument();
    expect(
      screen.getByText(/2 neue Zeilen liegen zwischen 01\.03\.2027 und 02\.03\.2027/),
    ).toBeInTheDocument();
    // The unreadable line is named with its reason and shown as text.
    expect(screen.getByText('Betrag nicht lesbar: 12,5x')).toBeInTheDocument();
    expect(screen.getByText('2027-03-02,Foo,12,5x')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /2 Bewegungen importieren/ }));
    expect(await screen.findByText('2 Bewegungen importiert')).toBeInTheDocument();
    expect(importCalls(network).map((call) => new URL(call.url).pathname)).toEqual([
      '/api/v1/bank/imports/preview',
      '/api/v1/bank/imports',
    ]);
    expect(screen.getByRole('button', { name: 'Bewegungen ansehen' })).toBeInTheDocument();
  });

  it('refuses a file of the wrong format with the expected and the found header (R-BANK-01)', async () => {
    const user = userEvent.setup();
    const network = backend({
      previewReply: () =>
        apiFailure(422, 'BANK_IMPORT_HEADER_MISMATCH', {
          // As the API sends them: lists of columns (a `;` file is one column to a `,` profile).
          expected: ['Booking Date', 'Value Date', 'Partner Name'],
          found: ['Datum;Betrag'],
        }),
    });
    await renderBank(`/bank/import?account=${ID.business}`, network);
    await screen.findByRole('heading', { name: 'Kontoauszug importieren' });
    await chooseFile(csv());
    await user.click(screen.getByRole('button', { name: 'Vorschau anzeigen' }));
    const banner = await screen.findByText('Nichts wurde importiert');
    expect(banner).toBeInTheDocument();
    expect(screen.getByText(/gefunden „Datum;Betrag“/)).toBeInTheDocument();
    expect(
      screen.getByText(/Erwartet: „Booking Date, Value Date, Partner Name“/),
    ).toBeInTheDocument();
    // Still on step 1: nothing to confirm.
    expect(screen.queryByRole('button', { name: /importieren/ })).toBeNull();
  });

  it('asks for a file before it reads anything', async () => {
    const user = userEvent.setup();
    const network = backend();
    await renderBank('/bank/import', network);
    await screen.findByRole('heading', { name: 'Kontoauszug importieren' });
    await user.click(screen.getByRole('button', { name: 'Vorschau anzeigen' }));
    expect(await screen.findByText('Wähle zuerst eine Datei.')).toBeInTheDocument();
    expect(importCalls(network)).toHaveLength(0);
  });

  it('refuses a file that is not CSV in the zone, without a request', async () => {
    const network = backend();
    await renderBank('/bank/import', network);
    await screen.findByRole('heading', { name: 'Kontoauszug importieren' });
    const input = document.querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement)) throw new Error('no file input');
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'bild.png', { type: 'image/png' })] },
    });
    await waitFor(() => {
      expect(screen.getByText(/keine CSV-Datei/)).toBeInTheDocument();
    });
    expect(importCalls(network)).toHaveLength(0);
  });

  it('lists the finished imports with their original files', async () => {
    await renderBank('/bank/imports');
    const table = await screen.findByRole('table', { name: 'Importe' });
    expect(within(table).getByText(bankImport.file.name)).toBeInTheDocument();
    expect(within(table).getByText('2 neu · 1 vorhanden')).toBeInTheDocument();
    expect(
      within(table).getByRole('link', { name: `${bankImport.file.name} herunterladen` }),
    ).toHaveAttribute('href', `/api/v1/bank/imports/${bankImport.id}/file`);
  });

  describe('CAMT.053', () => {
    const xml = () =>
      new File(['<?xml version="1.0"?><Document/>'], 'auszug-maerz.xml', {
        type: 'application/xml',
      });

    async function chooseXml() {
      const input = document.querySelector('input[type="file"]');
      if (!(input instanceof HTMLInputElement)) throw new Error('no file input');
      fireEvent.change(input, { target: { files: [xml()] } });
      await screen.findByText('auszug-maerz.xml', { selector: 'span' });
    }

    const camtBackend = (options: Parameters<typeof backend>[0] = {}) =>
      backend({
        accounts: [business, camtAccount, cash],
        previewReply: () => json(camtPreview),
        ...options,
      });

    it('shows the statement, holds back possibly existing lines and sends the chosen ones', async () => {
      const user = userEvent.setup();
      const network = camtBackend();
      await renderBank(`/bank/import?account=${ID.camt}`, network);
      await screen.findByRole('heading', { name: 'Kontoauszug importieren' });
      expect(screen.getByText('CAMT.053 (XML)')).toBeInTheDocument();
      expect(screen.getByText('XML, höchstens 5 MB')).toBeInTheDocument();

      await chooseXml();
      await user.click(screen.getByRole('button', { name: 'Vorschau anzeigen' }));
      expect(await screen.findByText('Buchungen im Auszug')).toBeInTheDocument();

      // What the statement says about itself.
      const facts = screen.getByRole('region', { name: 'Angaben des Kontoauszugs' });
      expect(within(facts).getByText('01.03.2027–31.03.2027')).toBeInTheDocument();
      expect(within(facts).getByText(/467,00\s€ am 31\.03\.2027/)).toBeInTheDocument();
      expect(within(facts).getByText('wird als „Saldo laut Bank“ übernommen')).toBeInTheDocument();
      expect(
        within(facts).getByText('2 übersprungen – sie kommen mit dem nächsten Auszug'),
      ).toBeInTheDocument();
      expect(within(facts).getByText('2 abgewählt')).toBeInTheDocument();
      expect(screen.getByText('Die Salden des Auszugs gehen nicht auf')).toBeInTheDocument();

      // Possibly there already: deselected, can be chosen one by one.
      const held = screen.getByRole('table', { name: 'Möglicherweise schon vorhanden' });
      const first = within(held).getByRole('checkbox', {
        name: /Buchung vom 01\.03\.2027 über .*10,00\s€ übernehmen/,
      });
      const second = within(held).getByRole('checkbox', {
        name: /Buchung vom 10\.03\.2027 über .*3,00\s€ übernehmen/,
      });
      expect(first).not.toBeChecked();
      expect(second).not.toBeChecked();
      expect(screen.getByRole('button', { name: /1 Bewegung importieren/ })).toBeEnabled();

      await user.click(second);
      expect(second).toBeChecked();
      expect(screen.getByText('1 zusätzlich ausgewählt')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /2 Bewegungen importieren/ }));
      expect(await screen.findByText('2 Bewegungen importiert')).toBeInTheDocument();

      const confirm = importCalls(network).find(
        (call) => new URL(call.url).pathname === '/api/v1/bank/imports',
      );
      expect(confirm?.form?.get('include')).toBe('3');
      expect(confirm?.form?.get('sha256')).toBe(camtPreview.sha256);
      expect(confirm?.form?.get('accountId')).toBe(ID.camt);
    });

    it('sends no include when nothing extra is chosen', async () => {
      const user = userEvent.setup();
      const network = camtBackend();
      await renderBank(`/bank/import?account=${ID.camt}`, network);
      await screen.findByRole('heading', { name: 'Kontoauszug importieren' });
      await chooseXml();
      await user.click(screen.getByRole('button', { name: 'Vorschau anzeigen' }));
      await user.click(await screen.findByRole('button', { name: /1 Bewegung importieren/ }));
      expect(await screen.findByText('2 Bewegungen importiert')).toBeInTheDocument();
      const confirm = importCalls(network).find(
        (call) => new URL(call.url).pathname === '/api/v1/bank/imports',
      );
      expect(confirm?.form?.has('include')).toBe(false);
    });

    it('names both formats when the file does not fit the account', async () => {
      const user = userEvent.setup();
      // As the API answers (camt-import.integration.test.ts): details `expected` and `found`.
      const network = camtBackend({
        previewReply: () =>
          apiFailure(422, 'BANK_IMPORT_FORMAT_MISMATCH', { expected: 'camt053', found: 'csv' }),
      });
      await renderBank(`/bank/import?account=${ID.camt}`, network);
      await screen.findByRole('heading', { name: 'Kontoauszug importieren' });
      await chooseXml();
      await user.click(screen.getByRole('button', { name: 'Vorschau anzeigen' }));
      expect(
        await screen.findByText('Die Datei passt nicht zum Importformat des Kontos'),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/auf CAMT\.053 \(XML\) eingestellt, die Datei ist eine CSV-Datei/),
      ).toBeInTheDocument();
    });

    it.each([
      ['BANK_IMPORT_ARCHIVE', 'Das ist ein ZIP-Archiv'],
      ['BANK_IMPORT_FORMAT_UNSUPPORTED', 'Diese CAMT-Version kennt BillJack noch nicht'],
      ['BANK_IMPORT_XML_INVALID', 'Die XML-Datei lässt sich nicht sicher lesen'],
      ['BANK_IMPORT_ACCOUNT_MISMATCH', 'Der Kontoauszug gehört zu einem anderen Konto'],
      ['BANK_IMPORT_CURRENCY_UNSUPPORTED', 'Nur Kontoauszüge in Euro'],
    ])('explains %s', async (code, title) => {
      const user = userEvent.setup();
      const network = camtBackend({ previewReply: () => apiFailure(422, code) });
      await renderBank(`/bank/import?account=${ID.camt}`, network);
      await screen.findByRole('heading', { name: 'Kontoauszug importieren' });
      await chooseXml();
      await user.click(screen.getByRole('button', { name: 'Vorschau anzeigen' }));
      expect(await screen.findByText(title)).toBeInTheDocument();
    });
  });
});
