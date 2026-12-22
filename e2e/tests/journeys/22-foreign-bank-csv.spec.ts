// A CSV of a bank BillJack does not know: the columns are assigned once (the app proposes most of
// them), the mapping is saved with the account – the second file of the same bank goes straight
// to the preview, without the step "Spalten zuordnen".
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';
import { ensureCompanyReady } from '../support/setup.ts';
import {
  berlinToday,
  confirmBankImport,
  ensureBankAccount,
  previewBankFile,
  runId,
} from '../support/ui.ts';
import { foreignBankCsv } from '../../../scripts/demo-data/bank-files.ts';
import { inventedIban } from '../../../scripts/demo-data/iban.ts';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ storageState: storageStatePath('owner') });

const id = runId();
const ACCOUNT = {
  name: `Fremdbank ${id}`,
  iban: inventedIban(5_000_000_005),
  format: 'CSV (eigene Zuordnung)' as const,
};

test('the columns are assigned once and the import brings the movements', async ({
  page,
  guard,
}) => {
  // By design the preview of a file without a saved mapping is answered 409: the app then shows
  // the step "Spalten zuordnen".
  guard.expectResponse(409, /^\/api\/v1\/bank\/imports\/preview$/);
  await ensureCompanyReady(page);
  await ensureBankAccount(page, ACCOUNT);
  await previewBankFile(page, ACCOUNT.name, {
    name: `fremd-${id}-1.csv`,
    mimeType: 'text/csv',
    content: foreignBankCsv(
      [
        {
          date: berlinToday(-2),
          name: `Kunde Epsilon ${id}`,
          reference: `Zahlung E-${id}`,
          cents: 12_300,
        },
        {
          date: berlinToday(-1),
          name: `Lieferant Zeta ${id}`,
          reference: `Rechnung Z-${id}`,
          cents: -4_500,
        },
      ],
      ACCOUNT.iban,
    ),
  });
  await expect(page.getByRole('list', { name: 'Schritte des Imports' })).toContainText(
    'Spalten zuordnen',
  );
  // The date, the amount and the purpose are proposed; the name of the other party is chosen by hand.
  await expect(page.getByRole('combobox', { name: 'Buchungstag' })).toContainText('Buchungstag');
  await page.getByRole('combobox', { name: 'Gegenpartei', exact: true }).click();
  await page.getByRole('option', { name: 'Zahlungspartner', exact: true }).click();
  const sample = page.getByRole('table', { name: 'Erste Zeilen der Datei' });
  await expect(sample.getByRole('cell', { name: `Kunde Epsilon ${id}` })).toBeVisible();
  await expect(sample.getByRole('cell', { name: 'lesbar' })).toHaveCount(2);
  await page.getByRole('button', { name: 'Weiter' }).click();
  await confirmBankImport(page);
});

test('the second file of the same bank needs no mapping', async ({ page }) => {
  await previewBankFile(page, ACCOUNT.name, {
    name: `fremd-${id}-2.csv`,
    mimeType: 'text/csv',
    content: foreignBankCsv(
      [
        {
          date: berlinToday(),
          name: `Kunde Eta ${id}`,
          reference: `Zahlung H-${id}`,
          cents: 8_000,
        },
      ],
      ACCOUNT.iban,
    ),
  });
  await expect(page.getByRole('main')).toContainText(`Kunde Eta ${id}`);
  // The step "Spalten zuordnen" counts as done at once: no column to choose, no "Weiter".
  await expect(page.getByRole('list', { name: 'Schritte des Imports' })).toContainText(
    'Spalten zuordnen (erledigt)',
  );
  await expect(page.getByRole('combobox', { name: 'Buchungstag' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Weiter' })).toHaveCount(0);
  await confirmBankImport(page);
});
