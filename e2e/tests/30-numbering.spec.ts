// Number ranges: defaults, raising the next number, and R-NUM-04 – a number never goes
// down. Only the invoice range is touched: the contact and product numbers of the other files
// must stay as they are.
import { expect, test } from '@playwright/test';
import { storageStatePath } from './support/accounts.ts';

test.use({ storageState: storageStatePath('owner') });

test('R-NUM-04: the default range shows RE-1001, raising works and the preview is right, lowering is refused and explained', async ({
  page,
}) => {
  await page.goto('/settings/number-sequences');
  const invoices = page.getByRole('row', { name: /^Rechnungen/ });
  await expect(invoices).toContainText('RE-%NUMBER');
  await expect(invoices).toContainText('1001');
  await expect(invoices).toContainText('RE-1001');

  await test.step('raise the next number', async () => {
    await page.getByRole('button', { name: 'Bearbeiten: Rechnungen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nummernkreis Rechnungen' });
    await expect(dialog.getByText('Mindestens 1001.')).toBeVisible();
    await dialog.getByRole('spinbutton', { name: 'Nächste Zahl' }).fill('2000');
    const preview = dialog.getByRole('region', { name: 'Vorschau' });
    await expect(preview).toContainText('RE-2000');
    await expect(preview).toContainText('RE-2001');
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByText('Nummernkreis gespeichert', { exact: true })).toBeVisible();
    await expect(invoices).toContainText('RE-2000');
  });

  await test.step('lowering is refused and says why', async () => {
    await page.getByRole('button', { name: 'Bearbeiten: Rechnungen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nummernkreis Rechnungen' });
    await expect(dialog.getByText('Mindestens 2000.')).toBeVisible();
    await dialog.getByRole('spinbutton', { name: 'Nächste Zahl' }).fill('1500');
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await expect(
      dialog.getByText('Die Zahl darf nicht kleiner werden. Gib mindestens 2000 ein.'),
    ).toBeVisible();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(invoices).toContainText('RE-2000');
  });

  await test.step('the other ranges are untouched', async () => {
    await expect(page.getByRole('row', { name: /^Kontakte/ })).toContainText('K-1003');
    await expect(page.getByRole('row', { name: /^Produkte/ })).toContainText('P-1001');
  });
});
