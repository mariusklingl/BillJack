// The tax reserve is switched on with an own rate: a card appears on the overview – it is no
// booking and leaves the EÜR as it was. A notice (Bescheid) about the advance payments is entered:
// the dates that need a payment show up on the work list.
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';
import { ensureCompanyReady } from '../support/setup.ts';
import { berlinToday, euerRow } from '../support/ui.ts';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ storageState: storageStatePath('owner') });

const year = Number(berlinToday().slice(0, 4));

test('the reserve is switched on with a rate: a card on the overview, the EÜR unchanged', async ({
  page,
}) => {
  await ensureCompanyReady(page);
  const incomeBefore = await euerRow(page, 'Summe Betriebseinnahmen', year);

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();
  await expect(page.getByRole('region', { name: /Rücklage/ })).toHaveCount(0);

  await page.goto('/settings/tax');
  const toggle = page.getByRole('switch', { name: /^Rücklage nach deinem Satz zeigen/ });
  if (!(await toggle.isChecked())) await toggle.check();
  await page.getByRole('textbox', { name: 'Dein Rücklage-Satz in %' }).fill('30');
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByText(/gespeichert/i).first()).toBeVisible();

  await page.goto('/');
  const card = page.getByRole('region', { name: /Rücklage/ });
  await expect(card).toBeVisible();
  await expect(card).toContainText('30');
  expect(await euerRow(page, 'Summe Betriebseinnahmen', year)).toBe(incomeBefore);
});

test('a notice about the advance payments puts the open dates on the work list', async ({
  page,
}) => {
  await page.goto('/settings/tax');
  await page.getByRole('button', { name: 'Neuer Bescheid' }).click();
  await page.getByRole('textbox', { name: 'Jahr', exact: true }).fill(String(year));
  await page.getByRole('textbox', { name: /^Q1/ }).fill('450');
  await page.getByRole('textbox', { name: /^Q2/ }).fill('450');
  await page.getByRole('textbox', { name: /^Q3/ }).fill('450');
  await page.getByRole('textbox', { name: /^Q4/ }).fill('450');
  await page.getByRole('button', { name: 'Bescheid speichern' }).click();
  const table = page.getByRole('table', { name: 'Erfasste Bescheide' });
  // a repeated run adds one more notice for the same year: any such row with the sum will do
  await expect(
    table
      .getByRole('row', { name: new RegExp(String(year)) })
      .filter({ hasText: '1.800,00' })
      .first(),
  ).toBeVisible();

  await page.goto('/work');
  await expect(page.getByRole('heading', { level: 1, name: 'Zu erledigen' })).toBeVisible();
  await expect(page.getByText(/Vorauszahlung/).first()).toBeVisible();
});
