// KI settings: the key is saved and never shown again; the receipt recognition is switched on
// per function; an uploaded receipt then gets suggestions from the built-in test provider (a fake
// server of the e2e stack – no real key, no call to the outside).
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';
import { ensureCompanyReady } from '../support/setup.ts';
import { stackInfo } from '../support/stack-info.ts';
import { berlinToday, confirmIdentity, runId } from '../support/ui.ts';
import { sampleReceiptPdf } from '../../../scripts/demo-data/sample-pdf.ts';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ storageState: storageStatePath('owner') });

const id = runId();
const KEY = 'sk-ant-erfunden-nur-fuer-den-test-0000';
const SUPPLIER = `Servermiete Muster ${id} GmbH`;

test('the key is saved, switched on per function – and never shown again', async ({
  page,
  guard,
}) => {
  guard.expectResponse(401, /^\/api\/v1\/ai\//);
  await ensureCompanyReady(page);
  await page.goto('/settings/ai');
  // The address comes first: a new address drops a stored key (it must not travel to another
  // host), so the key is saved after it.
  await page.getByRole('textbox', { name: 'Eigene Adresse' }).fill(stackInfo().fakeAiUrl);
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByText('KI-Einstellungen gespeichert', { exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'API-Schlüssel' }).fill(KEY);
  await page.getByRole('button', { name: 'Schlüssel speichern' }).click();
  const saved = page.getByText('Schlüssel gespeichert', { exact: true });
  await confirmIdentity(page, saved);
  await expect(saved).toBeVisible();
  await expect(page.getByText('Hinterlegt: endet auf 0000.', { exact: false })).toBeVisible();

  await expect(page.locator('body')).not.toContainText(KEY);
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'API-Schlüssel' })).toHaveValue('');
  await expect(page.locator('body')).not.toContainText(KEY);
  await expect(
    page
      .locator('input')
      .evaluateAll((inputs) =>
        inputs.map((input) => (input as unknown as { value: string }).value).join('|'),
      ),
  ).resolves.not.toContain(KEY);
});

test('with the function on, an uploaded receipt gets suggestions', async ({ page }) => {
  await page.goto('/settings/ai');
  await page.getByRole('textbox', { name: 'Eigene Adresse' }).fill(stackInfo().fakeAiUrl);
  const toggle = page.getByRole('switch', { name: /^Belege mit KI lesen/ });
  if (!(await toggle.isChecked())) await toggle.check();
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  // Switching a function on needs the person's consent: what goes where is named first.
  const consent = page.getByRole('alertdialog', { name: 'Daten an den KI-Anbieter senden?' });
  // (Already given in an earlier run on the same stack: then nothing is asked.)
  const asked = await consent.waitFor({ timeout: 4_000 }).then(
    () => true,
    () => false,
  );
  if (asked) {
    await expect(consent).toContainText(stackInfo().fakeAiUrl);
    await consent.getByRole('button', { name: 'Zustimmen und speichern' }).click();
  }
  await expect(toggle).toBeChecked();
  await page.getByRole('button', { name: 'Verbindung testen' }).click();
  await expect(page.getByText('Schlüssel gespeichert, aber noch nicht getestet')).toBeHidden();
  await expect(page.getByText('Verbindung funktioniert', { exact: true })).toBeVisible();

  await page.goto('/receipts');
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: 'servermiete.pdf',
      mimeType: 'application/pdf',
      buffer: sampleReceiptPdf({
        supplier: SUPPLIER,
        number: `SM-${id}`,
        date: berlinToday(),
        grossCents: 2_380,
      }),
    });
  await expect(page).toHaveURL(/\/receipts\/[0-9a-f-]{36}$/);
  // The suggestion is only a suggestion: it stands in a card, the form stays empty until it is
  // taken over – and nothing is written in stone.
  await expect(page.getByText('Quelle: KI')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(SUPPLIER, { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Gegenseite' })).toHaveValue('');
  await page.getByRole('button', { name: /^Übernehmen/ }).click();
  await expect(page.getByRole('textbox', { name: 'Gegenseite' })).toHaveValue(SUPPLIER);
  await expect(page.getByRole('textbox', { name: 'Belegnummer' })).toHaveValue(`SM-${id}`);
  await expect(page.getByText('Entwurf', { exact: true }).first()).toBeVisible();
});
