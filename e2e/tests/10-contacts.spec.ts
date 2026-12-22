// Contacts in the browser against the real API: create → number → detail → rename → search →
// archive → restore, and the role tabs. Runs as the owner on the fresh instance, so the first
// contact gets K-1001 (the default number range).
import { expect, test } from '@playwright/test';
import { storageStatePath } from './support/accounts.ts';

test.describe.configure({ mode: 'serial' });
test.use({ storageState: storageStatePath('owner') });

const ORG = 'Möwenweg Werkstätten GmbH';
const ORG_RENAMED = 'Seeblick Werkstätten GmbH';

test('an organisation with address and e-mail: numbered K-1001, listed, detail, rename, search', async ({
  page,
}) => {
  await test.step('open the sheet from the empty list', async () => {
    await page.goto('/contacts');
    await expect(page.getByRole('heading', { level: 1, name: 'Kontakte' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Noch keine Kontakte' })).toBeVisible();
    await page.getByRole('button', { name: 'Kontakt anlegen' }).first().click();
  });

  const sheet = page.getByRole('dialog', { name: 'Kontakt anlegen' });
  await test.step('fill in the organisation', async () => {
    await expect(sheet).toBeVisible();
    await sheet.getByRole('textbox', { name: 'Name', exact: true }).fill(ORG);
    await sheet.getByRole('textbox', { name: 'Straße und Nr. 1' }).fill('Hafenstraße 12');
    await sheet.getByRole('textbox', { name: 'PLZ 1' }).fill('20457');
    await sheet.getByRole('textbox', { name: 'Ort 1' }).fill('Hamburg');
    await sheet
      .getByRole('textbox', { name: 'Angabe 1', exact: true })
      .fill('buero@moewenweg.example');
    await sheet.getByRole('button', { name: 'Kontakt anlegen' }).click();
  });

  await test.step('the detail page shows the number and the data', async () => {
    await expect(page).toHaveURL(/\/contacts\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { level: 1, name: ORG })).toBeVisible();
    await expect(page.getByText('Nr. K-1001')).toBeVisible();
    const facts = page
      .getByRole('list', { name: 'Angaben zum Kontakt' })
      .or(page.getByLabel('Angaben zum Kontakt'));
    await expect(facts).toContainText('Hafenstraße 12');
    await expect(facts).toContainText('20457 Hamburg');
    await expect(facts).toContainText('buero@moewenweg.example');
  });

  await test.step('the list shows it with its number', async () => {
    await page.getByRole('link', { name: 'Kontakte', exact: true }).first().click();
    const row = page.getByRole('row', { name: new RegExp(ORG) });
    await expect(row).toBeVisible();
    await expect(row).toContainText('K-1001');
    await expect(row).toContainText('Organisation');
    await expect(row).toContainText('Hamburg');
    await expect(row).toContainText('buero@moewenweg.example');
  });

  await test.step('rename on the detail page', async () => {
    await page.getByRole('row', { name: new RegExp(ORG) }).click();
    await expect(page.getByRole('heading', { level: 1, name: ORG })).toBeVisible();
    await page.getByRole('button', { name: 'Bearbeiten' }).click();
    const edit = page.getByRole('dialog', { name: 'Kontakt bearbeiten' });
    await edit.getByRole('textbox', { name: 'Name', exact: true }).fill(ORG_RENAMED);
    await edit.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByRole('heading', { level: 1, name: ORG_RENAMED })).toBeVisible();
    await expect(page.getByText('Nr. K-1001')).toBeVisible();
  });

  await test.step('the search finds the new name, not the old one', async () => {
    await page.getByRole('link', { name: 'Kontakte', exact: true }).first().click();
    const search = page.getByRole('searchbox', { name: 'Kontakte durchsuchen' });
    await search.fill('Seeblick');
    await expect(page.getByRole('row', { name: new RegExp(ORG_RENAMED) })).toBeVisible();
    await search.fill('Möwenweg');
    await expect(page.getByRole('heading', { name: /Kein Kontakt für „Möwenweg“/ })).toBeVisible();
    await page.getByRole('button', { name: 'Suche zurücksetzen' }).click();
    await expect(page.getByRole('row', { name: new RegExp(ORG_RENAMED) })).toBeVisible();
  });
});

test('archive hides the contact from the list, "archiviert" shows it, restore brings it back', async ({
  page,
}) => {
  await page.goto('/contacts');
  await page.getByRole('row', { name: new RegExp(ORG_RENAMED) }).click();
  await expect(page.getByRole('heading', { level: 1, name: ORG_RENAMED })).toBeVisible();

  await test.step('archive after the confirmation', async () => {
    await page.getByRole('button', { name: 'Archivieren' }).click();
    const confirm = page.getByRole('alertdialog').or(page.getByRole('dialog'));
    await expect(confirm).toContainText(`${ORG_RENAMED} archivieren?`);
    await confirm.getByRole('button', { name: 'Archivieren' }).click();
    await expect(page.getByText('Dieser Kontakt ist archiviert.')).toBeVisible();
  });

  await test.step('gone from the list, visible under "Archivierte zeigen"', async () => {
    await page.getByRole('link', { name: 'Kontakte', exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Noch keine Kontakte' })).toBeVisible();
    await expect(page.getByRole('row', { name: new RegExp(ORG_RENAMED) })).toHaveCount(0);
    await page.getByRole('checkbox', { name: 'Archivierte zeigen' }).check();
    const row = page.getByRole('row', { name: new RegExp(ORG_RENAMED) });
    await expect(row).toBeVisible();
    await expect(row).toContainText('Archiviert');
  });

  await test.step('restore', async () => {
    await page.getByRole('row', { name: new RegExp(ORG_RENAMED) }).click();
    await page.getByRole('button', { name: 'Wiederherstellen' }).click();
    const confirm = page.getByRole('alertdialog').or(page.getByRole('dialog'));
    await confirm.getByRole('button', { name: 'Wiederherstellen' }).click();
    await expect(page.getByText('Dieser Kontakt ist archiviert.')).toHaveCount(0);
    await page.getByRole('link', { name: 'Kontakte', exact: true }).first().click();
    await expect(page.getByRole('row', { name: new RegExp(ORG_RENAMED) })).toBeVisible();
  });
});

test('a person as lead: the role tabs filter correctly', async ({ page }) => {
  await page.goto('/contacts');
  await page.getByRole('button', { name: 'Kontakt anlegen' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Kontakt anlegen' });
  await sheet.getByRole('radio', { name: 'Person', exact: true }).check();
  await sheet.getByRole('textbox', { name: 'Vorname' }).fill('Tom');
  await sheet.getByRole('textbox', { name: 'Nachname' }).fill('Brandt');
  await sheet.getByRole('checkbox', { name: 'Interessent' }).check();
  await sheet.getByRole('checkbox', { name: 'Kunde' }).uncheck();
  await sheet.getByRole('button', { name: 'Kontakt anlegen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /Brandt/ })).toBeVisible();
  await expect(page.getByText('Nr. K-1002')).toBeVisible();

  await page.getByRole('link', { name: 'Kontakte', exact: true }).first().click();
  const tabs = page.getByRole('tablist', { name: 'Rollen' });
  await expect(tabs.getByRole('tab', { name: /^Alle 2$/ })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: /^Kunden 1$/ })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: /^Interessenten 1$/ })).toBeVisible();

  await tabs.getByRole('tab', { name: /^Interessenten/ }).click();
  await expect(page.getByRole('row', { name: /Brandt/ })).toBeVisible();
  await expect(page.getByRole('row', { name: new RegExp(ORG_RENAMED) })).toHaveCount(0);
  await expect(page.getByRole('row', { name: /Brandt/ })).toContainText('Person');

  await tabs.getByRole('tab', { name: /^Kunden/ }).click();
  await expect(page.getByRole('row', { name: new RegExp(ORG_RENAMED) })).toBeVisible();
  await expect(page.getByRole('row', { name: /Brandt/ })).toHaveCount(0);

  await tabs.getByRole('tab', { name: /^Lieferanten/ }).click();
  await expect(page.getByRole('heading', { name: 'Keine Lieferanten gefunden' })).toBeVisible();
});
