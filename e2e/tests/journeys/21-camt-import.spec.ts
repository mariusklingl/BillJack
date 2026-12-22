// A CAMT.053 statement is imported: the preview names period and closing balance; a second
// statement that overlaps the first brings only the new movement, the known ones are recognised by
// their bank reference. ("Möglicherweise schon vorhanden" only appears after a change of format
// of the account – not covered here.)
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';
import { ensureCompanyReady } from '../support/setup.ts';
import {
  berlinToday,
  confirmBankImport,
  ensureBankAccount,
  german,
  previewBankFile,
  runId,
} from '../support/ui.ts';
import { camt053 } from '../../../scripts/demo-data/bank-files.ts';
import { inventedIban } from '../../../scripts/demo-data/iban.ts';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ storageState: storageStatePath('owner') });

const id = runId();
const ACCOUNT = {
  name: `CAMT-Konto ${id}`,
  iban: inventedIban(4_000_000_004),
  format: 'CAMT.053 · XML (alle Banken)' as const,
};
const today = berlinToday();
const weekAgo = berlinToday(-7);

const rows = [
  {
    date: berlinToday(-5),
    name: `Lieferant Alpha ${id}`,
    reference: `Rechnung A-${id}`,
    cents: -2_500,
    ref: `CAMT-${id}-1`,
  },
  {
    date: berlinToday(-3),
    name: `Kunde Beta ${id}`,
    reference: `Zahlung B-${id}`,
    cents: 17_500,
    ref: `CAMT-${id}-2`,
  },
];

const statement = (extra: typeof rows, messageId: string) =>
  camt053({
    messageId,
    ownIban: ACCOUNT.iban,
    ownName: 'Nordlicht Webstudio',
    from: weekAgo,
    to: today,
    openingCents: 100_000,
    rows: [...rows, ...extra],
  });

test('the preview names period and balances, the import brings the movements', async ({ page }) => {
  await ensureCompanyReady(page);
  await ensureBankAccount(page, ACCOUNT);
  await previewBankFile(page, ACCOUNT.name, {
    name: `camt-${id}.xml`,
    mimeType: 'application/xml',
    content: statement([], `MSG-${id}-1`),
  });
  const preview = page.getByRole('main');
  await expect(preview).toContainText('Buchungen im Auszug2');
  await expect(preview).toContainText(`Zeitraum laut Auszug${german(weekAgo)}–${german(today)}`);
  await expect(preview).toContainText('Endsaldo laut Bank1.150,00');
  await expect(preview).not.toContainText('möglicherweise vorhanden');
  await confirmBankImport(page);
});

test('an overlapping statement brings only the new movement, known ones are counted as existing', async ({
  page,
}) => {
  const extra = [
    {
      date: berlinToday(-1),
      name: `Kunde Gamma ${id}`,
      reference: `Zahlung C-${id}`,
      cents: 4_000,
      ref: `CAMT-${id}-3`,
    },
  ];
  await previewBankFile(page, ACCOUNT.name, {
    name: `camt-${id}-b.xml`,
    mimeType: 'application/xml',
    content: statement(extra, `MSG-${id}-2`),
  });
  const preview = page.getByRole('main');
  // The two known movements are recognised by their bank reference: only the new one is created.
  await expect(preview).toContainText('Buchungen im Auszug3');
  await expect(preview).toContainText('Neu1');
  await expect(preview).toContainText('Bereits vorhanden2');
  await expect(preview).toContainText(`Kunde Gamma ${id}`);
  await expect(preview).toContainText('Endsaldo laut Bank1.190,00');
  await confirmBankImport(page);
});
