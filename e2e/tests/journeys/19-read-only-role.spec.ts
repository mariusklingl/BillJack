// The role "Lesen" on every main page of the modules: the page opens and shows its content, but
// the main area offers no way to write – no button or link that creates, changes, imports,
// sends, writes in stone or deletes. (The rights of the first phase are covered in
// 70-rights.spec.ts; the API refusing a call made anyway is checked there as well.)
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';

test.use({ storageState: storageStatePath('readonly'), viewport: { width: 1440, height: 900 } });

const WRITE_ACTION =
  /^(Neue[rsmn]? |Neu$|.* anlegen|.* erstellen|.*Beleg hochladen|.*hochladen|.*importieren|Importieren|Speichern|Festschreiben|Stornieren|Korrigieren|Duplizieren|Senden|Löschen|Entfernen|Zuordnen|Jetzt erzeugen|Bearbeiten|Archivieren|Weitere Datei)/;

const MAIN_PAGES: readonly { path: string; heading: string | RegExp }[] = [
  { path: '/invoices', heading: 'Rechnungen' },
  { path: '/corrections', heading: 'Korrekturen' },
  { path: '/offers', heading: 'Angebote' },
  { path: '/recurring', heading: 'Wiederkehrende Rechnungen' },
  { path: '/dunning', heading: 'Mahnwesen' },
  { path: '/bank', heading: 'Bank' },
  { path: '/allocation', heading: 'Zuordnen' },
  { path: '/receipts', heading: 'Belege' },
  { path: '/assets', heading: /Anlage/ },
  // The mail settings are owner business: the page says so instead of showing the form.
  { path: '/settings/mail', heading: 'Dafür fehlt dir die Berechtigung.' },
  // (/settings/api stays out: a token belongs to the person and never carries more rights than
  // the role – "Token erstellen" is there for "Lesen" on purpose, see journey 16.)
];

for (const { path, heading } of MAIN_PAGES) {
  test(`${path}: readable, and no write action in the main area`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading }).first()).toBeVisible();
    await page.waitForLoadState('networkidle').catch(() => undefined);
    const actions: string[] = [];
    for (const node of await page
      .getByRole('main')
      .locator('button:visible, a[href]:visible')
      .all()) {
      actions.push(((await node.getAttribute('aria-label')) ?? (await node.innerText())).trim());
    }
    expect(actions.filter((name) => WRITE_ACTION.test(name))).toEqual([]);
  });
}

test('writing is refused by the API as well', async ({ page, guard }) => {
  guard.expectResponse(403, /^\/api\/v1\/offers$/);
  await page.goto('/invoices');
  const status = await page.evaluate(async () => {
    const reply = await fetch('/api/v1/offers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    return reply.status;
  });
  expect(status).toBe(403);
});
