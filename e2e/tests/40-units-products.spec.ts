// Units (settings) → products: a unit added in the settings is offered in the product
// form; a product gets P-1001, its unit and price in the list, and can be archived.
import { expect, test } from '@playwright/test';
import { storageStatePath } from './support/accounts.ts';

test.describe.configure({ mode: 'serial' });
test.use({ storageState: storageStatePath('owner') });

test('a new unit in the settings is saved and listed after the others', async ({ page }) => {
  await page.goto('/settings/units');
  await expect(page.getByRole('heading', { level: 1, name: 'Einheiten' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Bezeichnung der Einheit 1' })).toHaveValue(
    'Stück',
  );
  await page.getByRole('textbox', { name: 'Neue Einheit' }).fill('Wochen');
  await page.getByRole('button', { name: 'Hinzufügen' }).click();
  await expect(page.getByRole('textbox', { name: 'Bezeichnung der Einheit 7' })).toHaveValue(
    'Wochen',
  );
  // Wait for the answer of the API first: a missing toast then tells whether the call or the
  // message failed.
  const saved = page.waitForResponse(
    (reply) => reply.url().includes('/settings/units') && reply.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: 'Speichern' }).click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByText('Einheiten gespeichert', { exact: true })).toBeVisible();

  await test.step('a duplicate is refused', async () => {
    await page.getByRole('textbox', { name: 'Neue Einheit' }).fill('Wochen');
    await page.getByRole('button', { name: 'Hinzufügen' }).click();
    await expect(page.getByText('Diese Bezeichnung gibt es schon.')).toBeVisible();
  });

  await test.step('it is still there after a reload', async () => {
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Bezeichnung der Einheit 7' })).toHaveValue(
      'Wochen',
    );
  });
});

test('a product with unit and price: P-1001 in the list, archive and show archived', async ({
  page,
}) => {
  await page.goto('/products');
  await expect(page.getByRole('heading', { level: 1, name: 'Produkte' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Noch keine Produkte' })).toBeVisible();

  await test.step('create it', async () => {
    await page.getByRole('button', { name: 'Produkt anlegen' }).first().click();
    const sheet = page.getByRole('dialog', { name: 'Produkt anlegen' });
    await sheet.getByRole('textbox', { name: 'Name', exact: true }).fill('Website-Pflege');
    await sheet
      .getByRole('textbox', { name: 'Beschreibung' })
      .fill('Updates, Sicherung und Überwachung');
    await sheet.getByRole('combobox', { name: 'Einheit' }).click();
    await page.getByRole('option', { name: 'Wochen' }).click();
    await sheet.getByRole('textbox', { name: 'Preis je Einheit' }).fill('85,50');
    await sheet.getByRole('button', { name: 'Produkt anlegen' }).click();
    await expect(page.getByText('Produkt angelegt', { exact: true })).toBeVisible();
  });

  await test.step('the list shows number, unit and price', async () => {
    const row = page.getByRole('row', { name: /Website-Pflege/ });
    await expect(row).toBeVisible();
    await expect(row).toContainText('P-1001');
    await expect(row).toContainText('Wochen');
    await expect(row).toContainText(/85,50\s*€/);
    await expect(row).toContainText('Updates, Sicherung und Überwachung');
  });

  await test.step('archive it from the sheet', async () => {
    await page.getByRole('row', { name: /Website-Pflege/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Produkt bearbeiten' });
    await sheet.getByRole('button', { name: 'Archivieren' }).click();
    const confirm = page
      .getByRole('alertdialog')
      .or(page.getByRole('dialog', { name: /archivieren\?/ }));
    await expect(confirm).toContainText('Website-Pflege archivieren?');
    await confirm.getByRole('button', { name: 'Archivieren' }).click();
    await expect(page.getByText('Produkt archiviert', { exact: true })).toBeVisible();
    await expect(page.getByRole('row', { name: /Website-Pflege/ })).toHaveCount(0);
    await page.getByRole('checkbox', { name: 'Archivierte zeigen' }).check();
    await expect(page.getByRole('row', { name: /Website-Pflege/ })).toContainText('Archiviert');
  });
});

test('a second product with the unit "Monat" stays active in the list', async ({ page }) => {
  await page.goto('/products');
  await page.getByRole('button', { name: 'Produkt anlegen' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Produkt anlegen' });
  await sheet.getByRole('textbox', { name: 'Name', exact: true }).fill('Hosting-Paket');
  await sheet.getByRole('combobox', { name: 'Einheit' }).click();
  await page.getByRole('option', { name: 'Monat' }).click();
  await sheet.getByRole('textbox', { name: 'Preis je Einheit' }).fill('19');
  await sheet.getByRole('button', { name: 'Produkt anlegen' }).click();
  await expect(page.getByText('Produkt angelegt', { exact: true })).toBeVisible();
  const row = page.getByRole('row', { name: /Hosting-Paket/ });
  await expect(row).toContainText('P-1002');
  await expect(row).toContainText('Monat');
  await expect(row).toContainText(/19,00\s*€/);
});
