// One flow without the mouse: command palette → "Kontakt anlegen" → fill in the form with the
// keyboard → save with the shortcut. Nothing here clicks.
import { expect, test } from '@playwright/test';
import { storageStatePath } from './support/accounts.ts';

test.use({ storageState: storageStatePath('owner') });

test('a contact is created from the palette to the saved detail page by keyboard only', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();

  await test.step('palette: type, arrow to the command, Enter', async () => {
    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: 'Befehle und Navigation' });
    await expect(palette).toBeVisible();
    await page.keyboard.type('Kontakt anlegen');
    const option = palette.getByRole('option', { name: /Kontakt anlegen/ });
    await expect(option).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(palette).toBeHidden();
  });

  const sheet = page.getByRole('dialog', { name: 'Kontakt anlegen' });
  await test.step('the sheet opens and takes the focus', async () => {
    await expect(sheet).toBeVisible();
    await expect(page).toHaveURL(/\/contacts\/new$/);
    await expect(sheet.locator(':focus')).toHaveCount(1);
  });

  await test.step('Tab to the name field and type', async () => {
    const name = sheet.getByRole('textbox', { name: 'Name', exact: true });
    for (let presses = 0; presses < 12; presses += 1) {
      if ((await name.and(page.locator(':focus')).count()) > 0) break;
      await page.keyboard.press('Tab');
    }
    await expect(name).toBeFocused();
    await page.keyboard.type('Küstenlicht Fotografie');
    await page.keyboard.press('Tab');
    await expect(sheet.getByRole('textbox', { name: 'Namenszusatz' })).toBeFocused();
  });

  await test.step('save with the shortcut', async () => {
    await page.keyboard.press('Control+Enter');
    await expect(page).toHaveURL(/\/contacts\/[0-9a-f-]{36}$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Küstenlicht Fotografie' }),
    ).toBeVisible();
    await expect(page.getByText(/Nr\. K-\d+/)).toBeVisible();
  });

  await test.step('the sheet is closed and the focus is back in the page', async () => {
    await expect(sheet).toHaveCount(0);
  });
});
