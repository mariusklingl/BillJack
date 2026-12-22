// Text templates and letterhead: placeholders in the preview, unknown ones
// reported, a second template as default, the accent colour surviving a reload.
import { expect, test } from '@playwright/test';
import { storageStatePath } from './support/accounts.ts';

test.describe.configure({ mode: 'serial' });
test.use({ storageState: storageStatePath('owner') });

test('footer text: the preview inserts the sample values, an unknown placeholder is reported', async ({
  page,
}) => {
  await page.goto('/settings/text-templates');
  const region = page.getByRole('region', { name: 'Fußtext Rechnung' });
  await region.getByRole('button', { name: 'Vorlage Standard bearbeiten' }).click();
  const editor = page.getByRole('dialog', { name: 'Vorlage bearbeiten: Fußtext Rechnung' });
  const text = editor.getByRole('textbox', { name: 'Text' });
  const preview = editor.getByRole('region', { name: 'Vorschau mit Beispielwerten' });

  await text.fill('Bitte überweise {{document.total}} bis zum {{invoice.due_date}}.');
  await expect(preview).toContainText('Bitte überweise 1.190,00 € bis zum 29.03.2027.');

  await text.fill('Bitte überweise {{document.total}} an {{foo.bar}}.');
  await expect(editor.getByText('Unbekannte Platzhalter')).toBeVisible();
  await expect(editor.getByText(/foo\.bar/).first()).toBeVisible();

  await text.fill('Bitte überweise {{document.total}} bis zum {{invoice.due_date}}.');
  await expect(editor.getByText('Unbekannte Platzhalter')).toHaveCount(0);
  await editor.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Vorlage gespeichert', { exact: true })).toBeVisible();
  await expect(region.getByRole('row', { name: /Bitte überweise/ })).toBeVisible();
});

test('a second template becomes the default', async ({ page }) => {
  await page.goto('/settings/text-templates');
  const region = page.getByRole('region', { name: 'Fußtext Rechnung' });
  await region.getByRole('button', { name: 'Neue Vorlage: Fußtext Rechnung' }).click();
  const editor = page.getByRole('dialog', { name: 'Vorlage anlegen: Fußtext Rechnung' });
  await editor.getByRole('textbox', { name: 'Name' }).fill('Kurz');
  await editor.getByRole('textbox', { name: 'Text' }).fill('Vielen Dank für dein Vertrauen.');
  await editor.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Vorlage gespeichert', { exact: true })).toBeVisible();

  // The first template is the default, the new one offers to become it (and cannot be deleted
  // while it is the default – the old one can).
  await expect(
    region.getByRole('button', { name: 'Vorlage Standard zum Standard machen' }),
  ).toHaveCount(0);
  await region.getByRole('button', { name: 'Vorlage Kurz zum Standard machen' }).click();
  await expect(page.getByText('Standard geändert', { exact: true })).toBeVisible();
  await expect(
    region.getByRole('button', { name: 'Vorlage Kurz zum Standard machen' }),
  ).toHaveCount(0);
  await expect(
    region.getByRole('button', { name: 'Vorlage Standard zum Standard machen' }),
  ).toBeVisible();
});

test('letterhead: the accent colour is saved and still there after a reload', async ({ page }) => {
  await page.goto('/settings/layout');
  await expect(page.getByRole('heading', { level: 1, name: 'Briefpapier' })).toBeVisible();
  const presets = page.getByRole('radiogroup', { name: 'Vorgaben' });
  await expect(presets.getByRole('radio', { name: 'Petrol' })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Speichern' })).toBeDisabled();

  await presets.getByRole('radio', { name: 'Weinrot' }).click();
  await expect(presets.getByRole('radio', { name: 'Weinrot' })).toBeChecked();
  await expect(page.getByText('Nicht gespeicherte Änderungen').first()).toBeVisible();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Briefpapier gespeichert', { exact: true })).toBeVisible();

  await page.reload();
  await expect(
    page.getByRole('radiogroup', { name: 'Vorgaben' }).getByRole('radio', { name: 'Weinrot' }),
  ).toBeChecked();
  await expect(page.getByRole('region', { name: 'Vorschau des Briefpapiers' })).toBeVisible();
});
