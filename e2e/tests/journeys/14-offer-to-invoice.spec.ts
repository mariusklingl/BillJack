// An offer becomes an invoice: write the offer → write it in stone (own number range) → accept →
// "In Rechnung umwandeln" makes a draft invoice with the same items – clicking twice gives the
// same draft, not a second one.
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';
import { ensureCompanyReady } from '../support/setup.ts';
import { createContact, runId } from '../support/ui.ts';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ storageState: storageStatePath('owner') });

const id = runId();
const CUSTOMER = `Angebot Kunde ${id} GmbH`;
const state = { number: '', draft: '' };

test('an offer with an item is written in stone with a number of its own', async ({
  page,
  guard,
}) => {
  // Known behaviour of the app (reported): right after "Festschreiben" the editor asks
  // GET /offers/:id/check once more, and the server answers 409 because it is no draft any more.
  guard.expectResponse(409, /^\/api\/v1\/offers\/[0-9a-f-]{36}\/check$/);
  await ensureCompanyReady(page);
  await createContact(page, { name: CUSTOMER, email: `angebot-${id}@kunde.example` });
  await page.goto('/offers/new');
  await expect(page).toHaveURL(/\/offers\/[0-9a-f-]{36}\/edit$/);
  await page.getByRole('combobox', { name: 'Kontakt' }).click();
  await page.getByRole('option', { name: new RegExp(CUSTOMER) }).click();
  await page.getByRole('textbox', { name: 'Betreff' }).fill(`Angebot Onlineshop ${id}`);
  await page.getByRole('button', { name: 'Position hinzufügen' }).click();
  await page.getByRole('textbox', { name: 'Position 1 Leistung' }).fill('Onlineshop Grundgerüst');
  await page.getByRole('textbox', { name: 'Position 1 Menge' }).fill('1');
  const price = page.getByRole('textbox', { name: 'Position 1 Preis' });
  await price.fill('2400');
  await price.blur();
  await expect(page.getByRole('region', { name: 'Positionen' })).toContainText('2.400,00');
  await page.getByRole('button', { name: 'Speichern' }).click();
  // (not /gespeichert/: the hint "Ungespeicherte Änderungen" matches that, and the next click
  // would then save once more with the old revision)
  await expect(page.getByText('Angebot gespeichert', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Festschreiben' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Angebot festschreiben?' });
  await dialog.getByRole('button', { name: 'Festschreiben', exact: true }).click();
  await expect(page).toHaveURL(/\/offers\/[0-9a-f-]{36}$/);
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText(/^AN-\d+$/);
  state.number = (await heading.innerText()).trim();
});

test('the offer is accepted and converted: one draft invoice with the same items', async ({
  page,
}) => {
  await page.goto('/offers');
  await page.getByRole('row', { name: new RegExp(state.number) }).click();
  // Not accepted yet: no conversion offered.
  await expect(page.getByRole('button', { name: 'In Rechnung umwandeln' })).toHaveCount(0);
  await page
    .getByRole('button', { name: /Angenommen|Annehmen|angenommen/ })
    .first()
    .click();
  const accept = page.getByRole('alertdialog').or(page.getByRole('dialog'));
  if ((await accept.count()) > 0) {
    await accept
      .getByRole('button', { name: /Angenommen|Annehmen|Bestätigen|Speichern/ })
      .last()
      .click();
  }
  await expect(page.getByText(/angenommen/i).first()).toBeVisible();

  const convert = async () => {
    await page.getByRole('button', { name: 'In Rechnung umwandeln' }).click();
    await page
      .getByRole('alertdialog', { name: 'Rechnungsentwurf aus dem Angebot erstellen?' })
      .getByRole('button', { name: 'Entwurf erstellen' })
      .click();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\/edit$/);
  };
  await convert();
  state.draft = page.url();
  await expect(page.getByRole('textbox', { name: 'Position 1 Leistung' })).toHaveValue(
    'Onlineshop Grundgerüst',
  );
  await expect(page.getByRole('region', { name: 'Positionen' })).toContainText('2.400,00');

  // The second click leads to the same draft.
  await page.goto('/offers');
  await page.getByRole('row', { name: new RegExp(state.number) }).click();
  await convert();
  expect(page.url()).toBe(state.draft);
});
