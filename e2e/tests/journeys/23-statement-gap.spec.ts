// The statement coverage (R-BANK-07): two statements with a hole between them – the bank page
// names the gap with its period. It is a hint, never a lock: the gap is confirmed as "no
// movements in this period" (protocol entry), and the confirmation can be withdrawn.
import type { Page } from '@playwright/test';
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
  name: `Lücken-Konto ${id}`,
  iban: inventedIban(6_000_000_006),
  format: 'CAMT.053 · XML (alle Banken)' as const,
};

async function importStatement(
  page: Page,
  from: string,
  to: string,
  openingCents: number,
  cents: number,
  tag: string,
): Promise<void> {
  await previewBankFile(page, ACCOUNT.name, {
    name: `lueckenkonto-${id}-${tag}.xml`,
    mimeType: 'application/xml',
    content: camt053({
      messageId: `GAP-${id}-${tag}`,
      ownIban: ACCOUNT.iban,
      ownName: 'Nordlicht Webstudio',
      from,
      to,
      openingCents,
      rows: [
        {
          date: to,
          name: `Gegenseite ${tag} ${id}`,
          reference: `Buchung ${tag}-${id}`,
          cents,
          ref: `GAP-${id}-${tag}`,
        },
      ],
    }),
  });
  await confirmBankImport(page);
}

/** The import history of the account: the coverage of the statements stands on top. */
async function openCoverage(page: Page): Promise<void> {
  await page.goto('/bank/imports');
  await expect(page.getByRole('region', { name: 'Abdeckung der Kontoauszüge' })).toBeVisible();
}

/** The timeline of the account under test (every account has its own figure). */
const timelineOf = (page: Page) =>
  page
    .getByRole('region', { name: 'Abdeckung der Kontoauszüge' })
    .getByRole('figure')
    .filter({ hasText: ACCOUNT.name });

test('two statements with a hole between them: the bank page names the gap', async ({ page }) => {
  await ensureCompanyReady(page);
  await ensureBankAccount(page, ACCOUNT);
  await importStatement(page, berlinToday(-60), berlinToday(-50), 0, 5_000, 'A');
  await importStatement(page, berlinToday(-10), berlinToday(), 5_000, 7_000, 'B');

  await openCoverage(page);
  const coverage = timelineOf(page);
  await expect(coverage).toBeVisible();
  // The gap starts the day after the first statement and ends the day before the second.
  await expect(coverage).toContainText(german(berlinToday(-49)));
  await expect(coverage).toContainText(german(berlinToday(-11)));
});

test('the gap is confirmed as "no movements" and the confirmation is withdrawn again', async ({
  page,
}) => {
  await openCoverage(page);
  const coverage = timelineOf(page);
  await coverage
    .getByRole('button', { name: /^Keine Bewegungen in diesem Zeitraum: / })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'Keine Bewegungen in diesem Zeitraum?' });
  await expect(dialog).toContainText(ACCOUNT.name);
  await dialog.getByRole('button', { name: 'Keine Bewegungen bestätigen' }).click();
  // the message stands in the page and again in the polite live region of the toast area
  await expect(page.getByText(/Keine Bewegungen für .* bestätigt\./).first()).toBeVisible();
  const withdraw = coverage.getByRole('button', { name: /^Zurücknehmen: Bestätigung für / });
  await expect(withdraw).toBeVisible();
  await withdraw.click();
  await expect(page.getByText(/Bestätigung für .* zurückgenommen\./).first()).toBeVisible();
  await expect(
    coverage.getByRole('button', { name: /^Keine Bewegungen in diesem Zeitraum: / }).first(),
  ).toBeVisible();
});
