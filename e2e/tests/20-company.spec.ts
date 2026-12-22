// Company profile, tax status and the change log (settings): the "missing" hint goes
// away step by step, the log shows the change without the full IBAN.
import { expect, test } from '@playwright/test';
import { storageStatePath } from './support/accounts.ts';

test.describe.configure({ mode: 'serial' });
test.use({ storageState: storageStatePath('owner') });

// The published sample IBAN of the standard (valid check digits), spaced as people write it.
const IBAN = 'DE89 3704 0044 0532 0130 00';
// A second valid, invented-purpose sample IBAN for the private account (the log keeps four digits).
const PRIVATE_IBAN = 'DE02 1203 0000 0000 2020 51';

test('company profile: the hint names what is missing and shrinks as it is filled in', async ({
  page,
}) => {
  await page.goto('/settings/company');
  await expect(page.getByRole('heading', { level: 1, name: 'Unternehmen' })).toBeVisible();
  const hint = page.getByRole('status').filter({ hasText: 'Für Rechnungen fehlt noch etwas' });
  await expect(hint).toContainText('der Firmenname');
  await expect(hint).toContainText('die Anschrift');
  await expect(hint).toContainText('die Steuernummer');
  await expect(hint).toContainText('der Steuerstatus');

  await test.step('fill in name, address, tax number and save', async () => {
    const form = page.getByRole('form', { name: 'Unternehmen' });
    await form.getByRole('textbox', { name: 'Firma', exact: true }).fill('Nordlicht Webstudio');
    await form.getByRole('textbox', { name: 'Inhaber:in' }).fill('Jana Petersen');
    await form.getByRole('textbox', { name: 'Straße und Nr.' }).fill('Beispielweg 1');
    await form.getByRole('textbox', { name: 'PLZ' }).fill('24103');
    await form.getByRole('textbox', { name: 'Ort' }).fill('Kiel');
    await form.getByRole('textbox', { name: 'Steuernummer' }).fill('12/345/67890');
    await form.getByRole('textbox', { name: 'Private IBANs' }).fill(PRIVATE_IBAN);
    await form.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByText('Unternehmen gespeichert', { exact: true })).toBeVisible();
  });

  await test.step('only the tax status is still missing', async () => {
    await expect(hint).toContainText('der Steuerstatus');
    await expect(hint).not.toContainText('der Firmenname');
    await expect(hint).not.toContainText('die Anschrift');
    await expect(hint).not.toContainText('die Steuernummer');
  });
});

test('bank details: a account with a valid IBAN is added and shown on documents', async ({
  page,
}) => {
  await page.goto('/settings/company');
  await page.getByRole('button', { name: 'Konto hinzufügen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Konto hinzufügen' });
  await dialog.getByRole('textbox', { name: 'Bank' }).fill('Beispielbank Kiel');
  await dialog.getByRole('textbox', { name: 'Kontoinhaber:in' }).fill('Jana Petersen');
  await dialog.getByRole('textbox', { name: 'IBAN' }).fill('DE89 3704 0044 0532 0130 01');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  // A wrong check digit is refused and explained, the dialog stays open.
  await expect(dialog.getByText('Das ist keine gültige IBAN. Prüfe die Ziffern.')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'IBAN' }).fill(IBAN);
  await dialog.getByRole('switch', { name: /Auf Dokumenten zeigen/ }).click();
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Bankverbindung gespeichert', { exact: true })).toBeVisible();
  const row = page.getByRole('row', { name: /Beispielbank Kiel/ });
  await expect(row).toBeVisible();
  await expect(row).toContainText('Wird gezeigt');
});

test('tax status: set it with a reason, the page shows it and keeps the history', async ({
  page,
}) => {
  await page.goto('/settings/tax-status');
  await expect(
    page
      .getByRole('heading', { name: 'Noch kein Steuerstatus' })
      .or(page.getByText('Noch kein Steuerstatus').first()),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Steuerstatus festlegen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Steuerstatus ändern' });
  await dialog.getByRole('textbox', { name: 'Gilt ab' }).fill('01.01.2026');
  await expect(dialog.getByRole('radio', { name: /Kleinunternehmerregelung/ })).toBeChecked();
  await expect(dialog.getByRole('radio', { name: /Regelbesteuerung/ })).toBeDisabled();
  await dialog.getByRole('radio', { name: /Selbständige Arbeit/ }).check();
  await dialog.getByRole('textbox', { name: 'Grund' }).fill('Aufnahme der Tätigkeit');
  await dialog.getByRole('button', { name: 'Steuerstatus speichern' }).click();
  await expect(page.getByText('Steuerstatus gespeichert', { exact: true })).toBeVisible();

  const current = page.getByRole('region', { name: 'Aktueller Status' });
  await expect(current).toContainText('Kleinunternehmerregelung');
  await expect(current).toContainText('Selbständige Arbeit');
  await expect(current).toContainText('01.01.2026');
  const history = page.getByRole('table', { name: 'Verlauf' });
  await expect(history.getByRole('row', { name: /Aufnahme der Tätigkeit/ })).toBeVisible();

  await test.step('the hint on the company page is gone', async () => {
    await page.goto('/settings/company');
    await expect(page.getByRole('heading', { level: 1, name: 'Unternehmen' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Bankverbindungen' })).toContainText(
      'Beispielbank Kiel',
    );
    await expect(page.getByText('Für Rechnungen fehlt noch etwas')).toHaveCount(0);
  });
});

test('change log: shows the changes, a private IBAN only with its last four digits', async ({
  page,
}) => {
  await page.goto('/settings/changes');
  await expect(page.getByRole('heading', { level: 1, name: 'Änderungsprotokoll' })).toBeVisible();
  const table = page.getByRole('table', { name: 'Änderungsprotokoll' });
  await expect(table.getByRole('row', { name: /Unternehmen/ }).first()).toBeVisible();
  await expect(table.getByRole('row', { name: /Steuerstatus/ }).first()).toBeVisible();
  await expect(table.getByRole('row', { name: /Bankverbindungen/ }).first()).toBeVisible();
  await expect(table.getByRole('row', { name: /Jana Petersen/ }).first()).toBeVisible();
  const shown = (await page.locator('main').innerText()).replace(/\s/g, '');
  const privateIban = PRIVATE_IBAN.replace(/\s/g, '');
  expect(shown).not.toContain(privateIban);
  // Not even a long piece of it (the log keeps the last four digits only).
  expect(shown).not.toContain(privateIban.slice(4, 16));
  expect(shown).toContain('2051');
});
