// The data takeover with a fake server (answers in the shape of the contract, everything
// invented): owners only, start values that can be set while free and are fixed afterwards,
// the CSV flow for contacts (analyze → mapping → dry run → import) with nothing written before
// the last step, old invoices with their PDFs one request each, and the reconciliation.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { settingsSections } from '../settings/public.ts';
import { CsvImportPanel } from './CsvImportPanel.tsx';
import { LegacyPanel, pdfOf } from './LegacyPanel.tsx';
import { migrationModule } from './module.ts';
import { MigrationPage } from './MigrationPage.tsx';
import {
  analysis,
  apiError,
  CONTACTS_CSV,
  renderWithMigration,
  report,
  summary,
} from './migration-test-kit.tsx';

const writes = <Call extends { method: string }>(calls: Call[]) =>
  calls.filter((call) => call.method !== 'GET');
const path = (call: { url: string }) => new URL(call.url).pathname.replace('/api/v1/migration', '');

async function chooseFile(file: File, index = 0) {
  await waitFor(() => {
    expect(document.querySelectorAll('input[type="file"]').length).toBeGreaterThan(index);
  });
  const input = document.querySelectorAll('input[type="file"]')[index];
  if (!(input instanceof HTMLInputElement)) throw new Error('no file input');
  fireEvent.change(input, { target: { files: [file] } });
}

async function chooseFiles(files: File[]) {
  const input = await waitFor(() => {
    const found = document.querySelector('input[type="file"]');
    if (!(found instanceof HTMLInputElement)) throw new Error('no file input');
    return found;
  });
  fireEvent.change(input, { target: { files } });
}

const csv = (text = CONTACTS_CSV) => new File([text], 'kontakte.csv', { type: 'text/csv' });

describe('migration module', () => {
  it('has the page /settings/migration and the entry "Datenübernahme" for owners', () => {
    expect(migrationModule.routes.map((route) => route.path)).toEqual(['/settings/migration']);
    const section = settingsSections.find((entry) => entry.id === 'migration');
    expect(section?.href).toBe('/settings/migration');
    expect(section?.permission).toBe('manage');
  });
});

describe('MigrationPage', () => {
  it('MIG-01: a member sees why the page is closed and nothing is asked of the server', async () => {
    const { calls } = renderWithMigration(<MigrationPage />, { role: 'member' });
    expect(
      await screen.findByText('Die Datenübernahme ist Eigentümern und Verwaltern vorbehalten.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Nummernkreise' })).toBeNull();
    expect(calls.filter((call) => path(call).startsWith('/summary'))).toEqual([]);
  });

  it('R-NUM-05: ranges that are free have a field for the start value, the others are fixed', async () => {
    renderWithMigration(<MigrationPage />);
    const table = await screen.findByRole('table', { name: 'Nummernkreise' });
    expect(within(table).getAllByText('Festgeschrieben')).toHaveLength(1);
    expect(within(table).getAllByRole('textbox')).toHaveLength(3);
  });

  it('R-NUM-05: sets a start value and sends the range with it', async () => {
    const { calls } = renderWithMigration(<MigrationPage />);
    await userEvent.type(await screen.findByLabelText('Neuer Startwert – Rechnungen'), '1682');
    await userEvent.click(screen.getAllByRole('button', { name: 'Setzen' })[0] as HTMLElement);
    await waitFor(() => {
      expect(writes(calls)).toHaveLength(1);
    });
    const [call] = writes(calls);
    expect(path(call as { url: string })).toBe('/number-sequences');
    expect(call?.body).toEqual({ type: 'invoice', nextValue: 1682 });
    expect(await screen.findByText('Startwert gesetzt')).toBeInTheDocument();
  });

  it('R-NUM-05: a start value that is no number is not sent; a fixed range answers with a text', async () => {
    const { calls } = renderWithMigration(<MigrationPage />, {
      overrides: {
        'POST /number-sequences': () =>
          apiError(409, 'MIGRATION_SEQUENCE_IN_USE', { rule: 'R-NUM-05', type: 'invoice' }),
      },
    });
    const field = await screen.findByLabelText('Neuer Startwert – Rechnungen');
    await userEvent.type(field, 'abc');
    await userEvent.click(screen.getAllByRole('button', { name: 'Setzen' })[0] as HTMLElement);
    expect(
      await screen.findByText('Gib eine ganze Zahl von 1 bis 999.999.999 ein.'),
    ).toBeInTheDocument();
    expect(writes(calls)).toEqual([]);

    await userEvent.clear(field);
    await userEvent.type(field, '1500');
    await userEvent.click(screen.getAllByRole('button', { name: 'Setzen' })[0] as HTMLElement);
    expect(await screen.findByText('Nicht mehr änderbar')).toBeInTheDocument();
  });

  it('MIG-04: shows count and sums of the taken-over invoices and the last runs', async () => {
    renderWithMigration(<MigrationPage />, {
      summary: summary({
        legacy: { count: 2, grossCents: 169_000, openCents: 20_000 },
        runs: [
          {
            id: '0190a000-0000-7000-8000-000000000801',
            kind: 'legacy_invoice',
            rowsTotal: 1,
            createdCount: 1,
            duplicateCount: 0,
            invalidCount: 0,
            sumCents: 119_000,
            fileId: null,
            createdAt: '2027-03-05T09:00:00.000Z',
          },
        ],
      }),
    });
    expect(await screen.findByText('1.690,00 €')).toBeInTheDocument();
    expect(screen.getByText('200,00 €')).toBeInTheDocument();
    const runs = screen.getByRole('table', { name: 'Übernahmen' });
    expect(within(runs).getByText('Alte Rechnung')).toBeInTheDocument();
  });
});

describe('CsvImportPanel', () => {
  it('MIG-01: file → proposed mapping → dry run writes nothing → import, then the report', async () => {
    const { calls } = renderWithMigration(<CsvImportPanel kind="contacts" />);
    await chooseFile(csv());

    // The server proposed the columns; the person checks them (ColumnMapper).
    expect(await screen.findByText(/Ordne zu, welche Spalte/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Vorschau' }));
    expect(await screen.findByText('Vorschau – es wurde nichts geändert')).toBeInTheDocument();
    expect(screen.getByText('3 Zeilen: 1 neu, 1 schon da, 1 nicht lesbar.')).toBeInTheDocument();
    // Line number and reason – no content of the file.
    expect(screen.getByText('Die E-Mail-Adresse ist ungültig.')).toBeInTheDocument();
    expect(screen.getByText('Die Nummer gibt es schon.')).toBeInTheDocument();
    expect(writes(calls).map(path)).toEqual(['/analyze', '/preview']);

    await userEvent.click(screen.getByRole('button', { name: 'Jetzt übernehmen' }));
    expect(await screen.findByText('Übernommen', { selector: 'h3' })).toBeInTheDocument();
    expect(writes(calls).map(path)).toEqual(['/analyze', '/preview', '/import']);
    const sent = writes(calls)[2]?.body as Record<string, string>;
    expect(sent['kind']).toBe('contacts');
    expect(sent['file']).toBe('file:kontakte.csv');
    expect(JSON.parse(sent['mapping'] ?? '{}')).toMatchObject({
      dateFormat: 'DD.MM.YYYY',
      fields: { number: [0], organizationName: [1], zip: [2] },
    });
  });

  it('MIG-01: "Vorschau" waits for what is missing – a contact needs a name', async () => {
    renderWithMigration(<CsvImportPanel kind="contacts" />, {
      analysis: analysis({
        suggestion: { ...analysis().suggestion, fields: { number: [0] } },
      }),
    });
    await chooseFile(csv());
    expect(await screen.findByText(/Ordne zu, welche Spalte/)).toBeInTheDocument();
    expect(screen.getByText('Ordne mindestens Firma, Name oder Nachname zu.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Vorschau' })).toBeDisabled();
  });

  it('MIG-01: a file the server cannot read is said in words', async () => {
    renderWithMigration(<CsvImportPanel kind="contacts" />, {
      overrides: {
        'POST /analyze': () =>
          apiError(422, 'MIGRATION_FILE_UNREADABLE', { reason: 'too_many_rows' }),
      },
    });
    await chooseFile(csv());
    expect(
      await screen.findByText('Die Datei hat mehr als 5.000 Zeilen. Teile sie auf.'),
    ).toBeInTheDocument();
  });

  it('MIG-01: nothing new to take over – no import button', async () => {
    renderWithMigration(<CsvImportPanel kind="contacts" />, {
      preview: report({
        totals: { rows: 1, create: 0, duplicate: 1, invalid: 0 },
        lines: [{ line: 2, outcome: 'duplicate', reason: 'number_exists' }],
      }),
    });
    await chooseFile(csv());
    await userEvent.click(await screen.findByRole('button', { name: 'Vorschau' }));
    expect(await screen.findByText('Nichts Neues zu übernehmen.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Jetzt übernehmen' })).toBeNull();
  });
});

describe('LegacyPanel', () => {
  const rows = [
    {
      line: 2,
      number: 'R-2025-001',
      invoiceDate: '2025-03-15',
      serviceDate: null,
      dueDate: null,
      grossCents: 119_000,
      openCents: 0,
      recipientName: 'Tischlerei Holzwerk GmbH',
      customerNumber: 'K-77',
      subject: null,
      pdfName: 'r1.pdf',
    },
    {
      line: 3,
      number: 'R-2025-002',
      invoiceDate: '2025-05-02',
      serviceDate: null,
      dueDate: null,
      grossCents: 50_000,
      openCents: 20_000,
      recipientName: 'Anna Beispiel',
      customerNumber: null,
      subject: null,
      pdfName: null,
    },
  ];
  const legacyAnalysis = analysis({
    header: ['Nr', 'Datum', 'Brutto', 'Offen', 'Kunde'],
    samples: [['R-2025-001', '15.03.2025', '1.190,00', '0,00', 'Tischlerei Holzwerk GmbH']],
    suggestion: {
      ...analysis().suggestion,
      fields: { number: [0], invoiceDate: [1], gross: [2], open: [3], recipientName: [4] },
    },
  });
  const pdf = (name: string) => new File(['%PDF-1.4'], name, { type: 'application/pdf' });

  it('MIG-04: matches the PDFs to the lines by name, then sends one request per invoice', async () => {
    const { calls } = renderWithMigration(<LegacyPanel />, {
      analysis: legacyAnalysis,
      preview: report({
        kind: 'legacy_invoices',
        totals: { rows: 2, create: 2, duplicate: 0, invalid: 0 },
        lines: [],
        openSumCents: 20_000,
        legacyRows: rows,
      }),
    });
    await chooseFile(csv('Nr;Datum\n'));
    await userEvent.click(await screen.findByRole('button', { name: 'Vorschau' }));
    expect(await screen.findByText('Offene Beträge zusammen: 200,00 €')).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Rechnungen übernehmen' });
    expect(button).toBeDisabled();

    // The first line names its file, the second is found by `<number>.pdf`.
    await chooseFiles([pdf('R1.PDF'), pdf('r-2025-002.pdf')]);
    expect(await screen.findByText('2 von 2 PDFs zugeordnet.')).toBeInTheDocument();
    await waitFor(() => {
      expect(button).toBeEnabled();
    });
    await userEvent.click(button);
    expect(
      await screen.findByText('2 Rechnungen übernommen, 0 waren schon da.'),
    ).toBeInTheDocument();

    const legacy = calls.filter((call) => path(call) === '/legacy-invoices');
    expect(legacy).toHaveLength(2);
    expect(legacy[0]?.body).toMatchObject({
      number: 'R-2025-001',
      grossCents: '119000',
      openCents: '0',
      customerNumber: 'K-77',
      file: 'file:R1.PDF',
    });
    expect(legacy[1]?.body).toMatchObject({ number: 'R-2025-002', openCents: '20000' });
  });

  it('MIG-04: a missing company status is explained and the run stops', async () => {
    const { calls } = renderWithMigration(<LegacyPanel />, {
      analysis: legacyAnalysis,
      preview: report({
        kind: 'legacy_invoices',
        totals: { rows: 2, create: 2, duplicate: 0, invalid: 0 },
        lines: [],
        openSumCents: 0,
        legacyRows: rows,
      }),
      overrides: {
        'POST /legacy-invoices': () =>
          apiError(422, 'COMPANY_INCOMPLETE', { missing: ['tax_status'] }),
      },
    });
    await chooseFile(csv('Nr;Datum\n'));
    await userEvent.click(await screen.findByRole('button', { name: 'Vorschau' }));
    await screen.findByText(/Offene Beträge zusammen/);
    await chooseFiles([pdf('r1.pdf'), pdf('R-2025-002.pdf')]);
    await userEvent.click(await screen.findByRole('button', { name: 'Rechnungen übernehmen' }));
    expect(
      await screen.findByText(
        'Für diese Rechnung fehlt ein Steuerstatus zum Datum. Trag ihn unter Unternehmen nach.',
      ),
    ).toBeInTheDocument();
    expect(calls.filter((call) => path(call) === '/legacy-invoices')).toHaveLength(1);
  });

  it('pdfOf: a name matches without regard to case, and `<number>.pdf` is the fallback', () => {
    const [first, second] = rows as [(typeof rows)[0], (typeof rows)[0]];
    expect(pdfOf(first, [pdf('R1.PDF')])?.name).toBe('R1.PDF');
    expect(pdfOf(second, [pdf('r-2025-002.pdf')])?.name).toBe('r-2025-002.pdf');
    expect(pdfOf(second, [pdf('other.pdf')])).toBeNull();
  });
});
