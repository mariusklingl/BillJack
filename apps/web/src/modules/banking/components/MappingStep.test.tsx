// The step "Spalten zuordnen" of a `custom_csv` account on the import page.
// Files are invented; error answers are copied from custom-csv-import.integration.test.ts.
import { bankCsvMappingSchema } from '@billjack/contracts';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  apiFailure,
  backend,
  business,
  customAccount,
  ID,
  json,
  preview,
  renderBank,
  storedMapping,
  type Backend,
} from '../bank-test-kit.tsx';

const HEADER = 'Buchungstag;Wertstellung;Empfänger;Verwendungszweck;Betrag';
const LINES = [
  '03.03.2027;03.03.2027;Bäckerei Sonnenkorn;RE-2044 Wartung;1.234,50',
  '05.03.2027;06.03.2027;Cloudhost AG;Rechnung 88213;-10,71',
];

const csvFile = (lines: readonly string[]) =>
  new File([lines.join('\r\n') + '\r\n'], 'umsaetze-maerz.csv', { type: 'text/csv' });

const customBackend = (options: Backend = {}) =>
  backend({
    accounts: [business, customAccount],
    previewReply: () => json({ ...preview, profile: 'custom_csv' }),
    ...options,
  });

async function chooseFile(file: File) {
  const input = document.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) throw new Error('no file input');
  fireEvent.change(input, { target: { files: [file] } });
  await screen.findByText(file.name, { selector: 'span' });
}

const mappingPosts = (network: ReturnType<typeof backend>) =>
  network.calls.filter(
    (call) => call.method === 'POST' && new URL(call.url).pathname.endsWith('/import-mapping'),
  );
const previewPosts = (network: ReturnType<typeof backend>) =>
  network.calls.filter(
    (call) =>
      call.method === 'POST' && new URL(call.url).pathname === '/api/v1/bank/imports/preview',
  );

async function openMapping(
  network: ReturnType<typeof backend>,
  file: File = csvFile([HEADER, ...LINES]),
  path = `/bank/import?account=${ID.custom}`,
) {
  const user = userEvent.setup();
  await renderBank(path, network);
  await screen.findByRole('heading', { name: 'Kontoauszug importieren' });
  expect(await screen.findByText('CSV (eigene Zuordnung)')).toBeInTheDocument();
  await chooseFile(file);
  await user.click(screen.getByRole('button', { name: 'Vorschau anzeigen' }));
  await screen.findByRole('group', { name: 'Spalten zuordnen' });
  return user;
}

describe('MappingStep (custom_csv)', () => {
  it('proposes a mapping, shows the first lines as read and stores it only on "Weiter"', async () => {
    const network = customBackend();
    const user = await openMapping(network);
    // Four steps; nothing sent so far.
    expect(screen.getByText('2 Spalten zuordnen')).toBeInTheDocument();
    expect(mappingPosts(network)).toHaveLength(0);
    expect(previewPosts(network)).toHaveLength(0);

    // The proposal.
    expect(screen.getByRole('combobox', { name: /^Buchungstag/ })).toHaveTextContent('Buchungstag');
    expect(screen.getByRole('combobox', { name: /^Betrag/ })).toHaveTextContent('Betrag');
    expect(screen.getByRole('combobox', { name: 'Gegenpartei' })).toHaveTextContent('Empfänger');

    // The first lines as BillJack reads them.
    const table = screen.getByRole('table', { name: 'Erste Zeilen der Datei' });
    expect(within(table).getByText('03.03.2027')).toBeInTheDocument();
    expect(within(table).getByText('Cloudhost AG')).toBeInTheDocument();
    expect(within(table).getByText('RE-2044 Wartung')).toBeInTheDocument();
    expect(within(table).getByText(/\+1\.234,50/)).toBeInTheDocument();
    expect(within(table).getByText(/10,71/)).toBeInTheDocument();
    expect(within(table).getAllByText('lesbar')).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Weiter' }));
    expect(await screen.findByText('Bereits vorhanden')).toBeInTheDocument();
    const [save] = mappingPosts(network);
    expect(new URL(save?.url ?? '').pathname).toBe(
      `/api/v1/bank/accounts/${ID.custom}/import-mapping`,
    );
    expect(save?.form?.get('file')).toBeInstanceOf(File);
    const sent = save?.form?.get('mapping');
    expect(typeof sent).toBe('string');
    expect(bankCsvMappingSchema.parse(JSON.parse(typeof sent === 'string' ? sent : ''))).toEqual(
      storedMapping.mapping,
    );
    expect(previewPosts(network)).toHaveLength(1);
  });

  it('holds "Weiter" back until every required field has a column – chosen by keyboard', async () => {
    const network = customBackend();
    const user = await openMapping(
      network,
      csvFile(['Spalte A;Spalte B;Spalte C', '03.03.2027;Bäckerei Sonnenkorn;1.234,50']),
    );
    const next = screen.getByRole('button', { name: 'Weiter' });
    expect(next).toBeDisabled();
    expect(screen.getByText('Ordne noch zu: Buchungstag, Betrag.')).toBeInTheDocument();
    const date = screen.getByRole('combobox', { name: /^Buchungstag/ });
    expect(date).toBeRequired();
    expect(date).toHaveAccessibleDescription(/Wähle die Spalte für Buchungstag\./);
    expect(screen.getByText(/Sobald Buchungstag und Betrag zugeordnet sind/)).toBeInTheDocument();

    date.focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('listbox');
    await user.keyboard('{Enter}');
    const amount = screen.getByRole('combobox', { name: /^Betrag/ });
    amount.focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('listbox');
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(date).toHaveTextContent('Spalte A');
    expect(amount).toHaveTextContent('Spalte C');
    expect(next).toBeEnabled();
    expect(screen.queryByText(/Ordne noch zu/)).toBeNull();
    expect(mappingPosts(network)).toHaveLength(0);
  });

  it('names an unreadable sample line with its reason and column', async () => {
    const network = customBackend();
    const user = await openMapping(
      network,
      csvFile([HEADER, '2027-03-03;2027-03-03;Cloudhost AG;Rechnung 88213;-10,71']),
    );
    // The proposal reads the ISO date; another format makes the line unreadable.
    expect(screen.getByRole('button', { name: 'Weiter' })).toBeEnabled();
    await user.click(screen.getByRole('combobox', { name: 'Datumsformat' }));
    await user.click(await screen.findByRole('option', { name: 'TT.MM.JJJJ' }));
    const table = screen.getByRole('table', { name: 'Erste Zeilen der Datei' });
    expect(
      within(table).getByText('Buchungstag nicht lesbar (Spalte „Buchungstag“)'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Weiter' })).toBeDisabled();
    expect(
      screen.getByText(/Mindestens eine der ersten Zeilen ist nicht lesbar/),
    ).toBeInTheDocument();
  });

  it('shows the line the server could not read and stays on the step', async () => {
    const network = customBackend({
      saveMappingReply: () =>
        apiFailure(422, 'BANK_IMPORT_ROW_UNREADABLE', {
          line: 8,
          column: 1,
          columnName: 'Buchungstag',
          problem: 'booking_date_invalid',
        }),
    });
    const user = await openMapping(network);
    await user.click(screen.getByRole('button', { name: 'Weiter' }));
    expect(await screen.findByText('Zeile 8 lässt sich nicht lesen')).toBeInTheDocument();
    expect(
      screen.getByText(
        /Buchungstag nicht lesbar in Spalte „Buchungstag“\. Es wurde nichts gespeichert/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Spalten zuordnen' })).toBeInTheDocument();
    expect(previewPosts(network)).toHaveLength(0);
  });

  it('with a stored mapping goes straight to the preview', async () => {
    const user = userEvent.setup();
    const network = customBackend({ mapping: storedMapping });
    await renderBank(`/bank/import?account=${ID.custom}`, network);
    expect(
      await screen.findByText('Spalten nach deiner gespeicherten Zuordnung'),
    ).toBeInTheDocument();
    await chooseFile(csvFile([HEADER, ...LINES]));
    await user.click(screen.getByRole('button', { name: 'Vorschau anzeigen' }));
    expect(await screen.findByText('Bereits vorhanden')).toBeInTheDocument();
    expect(mappingPosts(network)).toHaveLength(0);
  });

  it('a changed header refuses the file and offers to map anew (R-BANK-01)', async () => {
    const user = userEvent.setup();
    const network = customBackend({
      mapping: storedMapping,
      previewReply: () =>
        apiFailure(422, 'BANK_IMPORT_HEADER_MISMATCH', {
          expected: ['Buchungstag', 'Wertstellung', 'Empfänger', 'Verwendungszweck', 'Betrag'],
          found: ['Buchungstag', 'Wertstellung', 'Empfänger', 'Verwendungszweck', 'Umsatz'],
        }),
    });
    await renderBank(`/bank/import?account=${ID.custom}`, network);
    await screen.findByText('Spalten nach deiner gespeicherten Zuordnung');
    await chooseFile(csvFile([HEADER.replace('Betrag', 'Umsatz'), ...LINES]));
    await user.click(screen.getByRole('button', { name: 'Vorschau anzeigen' }));
    expect(
      await screen.findByText('Die Kopfzeile passt nicht zur gespeicherten Zuordnung'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Gefunden: „.*Umsatz“/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Zuordnung neu festlegen' }));
    expect(await screen.findByRole('group', { name: 'Spalten zuordnen' })).toBeInTheDocument();
    expect(screen.queryByText('Die Kopfzeile passt nicht zur gespeicherten Zuordnung')).toBeNull();
  });

  it('maps anew from the account settings (?remap=1)', async () => {
    const network = customBackend({ mapping: storedMapping });
    await openMapping(
      network,
      csvFile([HEADER, ...LINES]),
      `/bank/import?account=${ID.custom}&remap=1`,
    );
    expect(previewPosts(network)).toHaveLength(0);
  });
});
