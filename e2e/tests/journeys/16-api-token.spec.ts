// An API token is shown exactly once: right after "Erstellen" in the dialog; later only name,
// rights and expiry stay. The token works against the API (read right) – and does not reach
// what it was not given.
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';
import { confirmIdentity, runId } from '../support/ui.ts';

test.use({ storageState: storageStatePath('owner') });

test('a token is displayed once, works with its rights, and is gone from the page afterwards', async ({
  page,
  playwright,
  baseURL,
  guard,
}) => {
  // By design an attempt without a recent confirmation is answered 401: the app then asks for
  // password and code (the 401 is absent when an earlier step of the run has confirmed already).
  guard.expectResponse(401, /^\/api\/v1\/api-access\/tokens$/);
  const name = `Skript ${runId()}`;
  await page.goto('/settings/api');
  await page.getByRole('button', { name: 'Token erstellen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Token erstellen' });
  await dialog.getByRole('textbox', { name: 'Name' }).fill(name);
  await expect(dialog.getByRole('checkbox', { name: /^Lesen/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Erstellen' }).click();

  const shown = page.getByRole('dialog').filter({ hasText: /bj_/ });
  await confirmIdentity(page, shown);
  await expect(shown).toBeVisible();
  const token = /bj_[A-Za-z0-9_-]+/.exec(await shown.innerText())?.[0] ?? '';
  expect(token.length).toBeGreaterThan(20);

  // The token reads – but a write is refused: it carries the read right only.
  const api = await playwright.request.newContext({ baseURL: baseURL ?? '' });
  const read = await api.get('/api/v1/contacts', { headers: { authorization: `Bearer ${token}` } });
  expect(read.status()).toBe(200);
  const write = await api.post('/api/v1/contacts', {
    headers: { authorization: `Bearer ${token}`, origin: baseURL ?? '' },
    data: { name: 'Darf nicht entstehen' },
  });
  expect([401, 403]).toContain(write.status());
  await api.dispose();

  await shown
    .getByRole('button', { name: /Schließen|Fertig/ })
    .first()
    .click();
  await expect(shown).toBeHidden();
  const row = page.getByRole('row', { name: new RegExp(name) });
  await expect(row).toBeVisible();
  await expect(page.locator('body')).not.toContainText(token);
  await page.reload();
  await expect(page.getByRole('row', { name: new RegExp(name) })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(token);
  await expect(page.locator('body')).not.toContainText(/bj_[A-Za-z0-9_-]{20,}/);
});
