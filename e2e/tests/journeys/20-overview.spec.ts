// The overview shows the same numbers as the EÜR of the year, and the work list leads to the
// page where the open thing is done: a payment that matches nothing appears under "Zu erledigen",
// the click lands on the allocation page.
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';
import { ensureCompanyReady } from '../support/setup.ts';
import {
  berlinToday,
  cents,
  createFinalizedInvoice,
  euerRow,
  importRows,
  runId,
} from '../support/ui.ts';
import { inventedIban } from '../../../scripts/demo-data/iban.ts';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ storageState: storageStatePath('owner') });

const id = runId();
const year = Number(berlinToday().slice(0, 4));

test('the year numbers of the overview are those of the EÜR', async ({ page }) => {
  await ensureCompanyReady(page);
  const number = await createFinalizedInvoice(page, {
    customer: `Übersicht Kunde ${id} GmbH`,
    email: `uebersicht-${id}@kunde.example`,
    subject: `Projekt ${id}`,
    items: [{ title: 'Konzeption', quantity: '1', price: '640' }],
  });
  await importRows(page, [
    {
      date: berlinToday(),
      name: `Übersicht Kunde ${id} GmbH`,
      iban: inventedIban(3_000_000_003),
      reference: `${number} Konzeption`,
      cents: 64_000,
    },
  ]);
  await page.goto('/allocation');
  await page
    .getByRole('table', { name: 'Bewegungen zum Zuordnen' })
    .getByRole('row', { name: new RegExp(number) })
    .click();
  // By hand: tick the invoice in the document list, then assign the selection.
  await page
    .getByRole('row', { name: new RegExp(`${number} Übersicht`) })
    .getByRole('checkbox')
    .check();
  await page.getByRole('button', { name: 'Auswahl zuordnen' }).click();
  await expect(page.getByText(/zugeordnet/i).first()).toBeVisible();

  const income = await euerRow(page, 'Summe Betriebseinnahmen', year);
  const expenses = await euerRow(page, 'Summe Betriebsausgaben', year);
  expect(income).toBeGreaterThanOrEqual(64_000);

  await page.goto('/');
  const group = page.getByRole('group', { name: `Jahr ${String(year)}` });
  await expect(group).toContainText('Wie in der EÜR');
  const text = await group.innerText();
  // the third figure is called "Gewinn" or, when negative, "Verlust" (with a minus sign)
  const read = (label: string): number =>
    cents(new RegExp(`(?:${label})\\s*([−-]?[\\d.]+,\\d{2})\\s*€`, 'i').exec(text)?.[1] ?? 'x');
  expect(read('Einnahmen')).toBe(income);
  expect(read('Ausgaben')).toBe(expenses);
  expect(read('Gewinn|Verlust')).toBe(income - expenses);
});

test('an unassigned payment appears on the work list, and the click leads to the allocation', async ({
  page,
}) => {
  const reference = `Rätselhafte Gutschrift ${id}`;
  await importRows(page, [
    {
      date: berlinToday(),
      name: `Unbekannt ${id}`,
      iban: inventedIban(3_000_000_004),
      reference,
      cents: 1_234,
    },
  ]);
  await page.goto('/work');
  await expect(page.getByRole('heading', { level: 1, name: 'Zu erledigen' })).toBeVisible();
  const entry = page.getByRole('link', { name: /zuordnen|Zahlung|Bewegung/i }).first();
  await expect(entry).toBeVisible();
  await entry.click();
  await expect(page).toHaveURL(/\/allocation/);
  await expect(page.getByRole('heading', { level: 1, name: 'Zuordnen' })).toBeVisible();
});
