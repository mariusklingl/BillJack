// The mailbox inbox on the dev stack, which has no IMAP server (the mail catcher only receives):
// the settings page says what is missing, the list "Eingang" is empty with its tabs. Reading real
// mails with PDF attachments is not covered here.
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';

test.use({ storageState: storageStatePath('owner') });

test('without an IMAP access the settings page names the first step', async ({ page }) => {
  await page.goto('/settings/inbox');
  await expect(page.getByRole('heading', { level: 1, name: 'Posteingang' })).toBeVisible();
  await expect(page.getByText('Erst den IMAP-Zugang einrichten')).toBeVisible();
  await expect(
    page.getByText('Es liest nur: keine E-Mail wird gelöscht', { exact: false }),
  ).toBeVisible();
});

test('the list "Eingang" is empty and says where new attachments will appear', async ({ page }) => {
  await page.goto('/receipts/inbox');
  await expect(page.getByRole('heading', { level: 1, name: 'Eingang' })).toBeVisible();
  const tabs = page.getByRole('tablist', { name: 'Eingänge nach Stand' });
  await expect(tabs.getByRole('tab', { name: /^Zu prüfen/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('heading', { level: 2, name: 'Nichts zu prüfen' })).toBeVisible();
  await expect(page.getByText('Neue Anhänge aus deinem Postfach erscheinen hier.')).toBeVisible();
});
