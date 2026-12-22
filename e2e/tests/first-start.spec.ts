// The app end to end in a real browser against the real API and a fresh database. One serial
// story: the order matters (set-up first, then the later flows use the account it created).
import { expect, test, type Page } from '@playwright/test';
import { E2E_SETUP_TOKEN } from '../playwright.config.ts';
import { writeStackSecrets } from './support/accounts.ts';
import { api, freshCode, inviteByApi, OWNER, signedInApi } from './support/stack.ts';

test.describe.configure({ mode: 'serial' });
test.setTimeout(120_000);

const state: { secret: string; recoveryCodes: string[] } = { secret: '', recoveryCodes: [] };

// The later files sign in again with what this story created. Recovery codes 0–6 are used up
// here; the secrets go to a file under test-results/ (not versioned), never into the report.
test.afterAll(() => {
  if (state.recoveryCodes.length === 10) {
    writeStackSecrets({
      ownerPassword: OWNER.password,
      ownerSecret: state.secret,
      ownerRecoveryCodes: state.recoveryCodes.slice(7),
    });
  }
});

async function readKey(page: Page): Promise<string> {
  const groups = await page.getByLabel('Einrichtungs-Schlüssel').locator('span').allTextContents();
  return groups.join('');
}

test('without the setup token the setup does not exist (API)', async () => {
  const client = await api();
  expect(await (await client.get('/api/v1/setup')).json()).toEqual({ setupRequired: true });
  expect((await client.post('/api/v1/setup', { data: OWNER })).status()).toBe(404);
  await client.dispose();
});

test('a protected page without session leads to the sign-in and the sign-in returns to it', async ({
  page,
}) => {
  await page.goto('/account');
  await expect(page).toHaveURL(/\/sign-in\?redirect=%2Faccount$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Anmelden' })).toBeVisible();
});

test('setup → second factor → recovery codes → start page', async ({ page }) => {
  await page.goto('/setup');
  await page.getByLabel('Einrichtungs-Token').fill(E2E_SETUP_TOKEN);
  await page.getByLabel('Dein Name').fill(OWNER.name);
  await page.getByLabel('E-Mail-Adresse').fill(OWNER.email);
  await page.getByLabel('Name des Arbeitsbereichs').fill(OWNER.workspaceName);
  await page.getByLabel('Passwort', { exact: true }).fill(OWNER.password);
  await page.getByLabel('Passwort wiederholen').fill(OWNER.password);
  await page.getByRole('button', { name: 'Konto anlegen' }).click();

  await expect(
    page.getByRole('heading', { level: 1, name: 'Zwei-Faktor-Anmeldung einrichten' }),
  ).toBeVisible();
  await expect(page.getByRole('img', { name: 'QR-Code für die Authenticator-App' })).toBeVisible();
  state.secret = await readKey(page);
  expect(state.secret).toMatch(/^[A-Z2-7]{16,}$/);
  await page.getByLabel('Code aus der App').fill(await freshCode(state.secret));
  await page.getByRole('button', { name: 'Code bestätigen' }).click();

  await expect(
    page.getByRole('heading', { level: 1, name: 'Wiederherstellungscodes sichern' }),
  ).toBeVisible();
  const items = page.getByRole('list', { name: 'Wiederherstellungscodes' }).locator('li');
  await expect(items).toHaveCount(10);
  state.recoveryCodes = (await items.allTextContents()).map((text) =>
    text.replace(/^\d+\./, '').trim(),
  );
  await expect(page.getByRole('button', { name: 'Weiter zu BillJack' })).toBeDisabled();
  await page.getByLabel('Ich habe die Codes sicher abgelegt.').check();
  await page.getByRole('button', { name: 'Weiter zu BillJack' }).click();

  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();
});

test('the setup is closed for good (API)', async () => {
  const client = await api();
  expect(await (await client.get('/api/v1/setup')).json()).toEqual({ setupRequired: false });
  const again = await client.post('/api/v1/setup', {
    data: { ...OWNER, email: 'zweiter@billjack.example' },
    headers: { 'X-Setup-Token': E2E_SETUP_TOKEN },
  });
  expect(again.status()).toBe(404);
  await client.dispose();
});

const LENA = {
  name: 'Lena Berger',
  email: 'lena@billjack.example',
  password: 'noch ein erfundenes Passwort 2',
};
const lena: { secret: string } = { secret: '' };

/** Password and code of the owner (or another account) on the sign-in page; `step` picks a fresh code. */
async function signInOwner(page: Page, secret: string, password = OWNER.password) {
  await page.getByLabel('E-Mail-Adresse').fill(OWNER.email);
  await page.getByLabel('Passwort', { exact: true }).fill(password);
  await page.getByRole('button', { name: /Anmelden/ }).click();
  await page.getByLabel('Code', { exact: true }).fill(await freshCode(secret));
  await page.getByRole('button', { name: /Bestätigen/ }).click();
}

/** Sign-in step with one of the recovery codes (no authenticator code needed; each works once). */
async function signInWithRecoveryCode(page: Page, index: number) {
  await page.getByLabel('E-Mail-Adresse').fill(OWNER.email);
  await page.getByLabel('Passwort', { exact: true }).fill(OWNER.password);
  await page.getByRole('button', { name: /Anmelden/ }).click();
  await page.getByRole('link', { name: 'Wiederherstellungscode verwenden' }).click();
  await page
    .getByRole('textbox', { name: 'Wiederherstellungscode' })
    .fill(state.recoveryCodes[index] ?? '');
  await page.getByRole('button', { name: /Anmelden/ }).click();
  await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible();
}

async function signOutViaMenu(page: Page) {
  await page.getByRole('button', { name: /Jana Petersen|Lena Berger/ }).click();
  await page.getByRole('menuitem', { name: 'Abmelden' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Anmelden' })).toBeVisible();
}

test('sign out → sign in with password and code', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/sign-in\?redirect=%2F$|\/sign-in$/);
  await signInOwner(page, state.secret);
  await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();
  await signOutViaMenu(page);
  await signInOwner(page, state.secret);
  await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();
});

test('sign in with a recovery code; each code works once', async ({ page }) => {
  // A session of the previous test is still in the cookies of another context: this one is new.
  await page.goto('/sign-in');
  await page.getByLabel('E-Mail-Adresse').fill(OWNER.email);
  await page.getByLabel('Passwort', { exact: true }).fill(OWNER.password);
  await page.getByRole('button', { name: /Anmelden/ }).click();
  await page.getByRole('link', { name: 'Wiederherstellungscode verwenden' }).click();
  const code = state.recoveryCodes[0] ?? '';
  await page.getByRole('textbox', { name: 'Wiederherstellungscode' }).fill(code);
  await page.getByRole('button', { name: /Anmelden/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();
  await signOutViaMenu(page);

  await page.getByLabel('E-Mail-Adresse').fill(OWNER.email);
  await page.getByLabel('Passwort', { exact: true }).fill(OWNER.password);
  await page.getByRole('button', { name: /Anmelden/ }).click();
  await page.getByRole('link', { name: 'Wiederherstellungscode verwenden' }).click();
  await page.getByRole('textbox', { name: 'Wiederherstellungscode' }).fill(code);
  await page.getByRole('button', { name: /Anmelden/ }).click();
  await expect(page.getByRole('alert')).toContainText('Der Code stimmt nicht');
  // The sign-in errors never say whether the account exists.
  await expect(page.getByRole('alert')).not.toContainText(/Konto|existiert/);
});

test('a protected page leads to the sign-in and back after the sign-in; foreign targets are ignored', async ({
  page,
}) => {
  await page.goto('/sign-in?redirect=https%3A%2F%2Fevil.example%2F');
  await signInWithRecoveryCode(page, 1);
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
  await signOutViaMenu(page);

  await page.goto('/account');
  await expect(page).toHaveURL(/\/sign-in\?redirect=%2Faccount$/);
  await signInWithRecoveryCode(page, 2);
  await expect(page).toHaveURL(/\/account$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Profil und Sicherheit' }),
  ).toBeVisible();
});

test('invitation: new account as "Lesen", token only in the fragment', async ({ browser }) => {
  const owner = await signedInApi(state.recoveryCodes[3] ?? '');
  const acceptUrl = await inviteByApi(owner, state.secret, LENA.email, 'readonly');
  await owner.dispose();
  expect(new URL(acceptUrl).search).toBe('');
  const token = new URL(acceptUrl).hash.slice(1);

  const context = await browser.newContext();
  const page = await context.newPage();
  const urls: string[] = [];
  page.on('request', (request) => urls.push(request.url()));
  await page.goto(acceptUrl);
  await expect(page.getByRole('heading', { level: 1, name: 'Einladung annehmen' })).toBeVisible();
  await expect(
    page.getByText('Rolle: ', { exact: false }).or(page.getByText(/Lesen – du kannst/)),
  ).toBeVisible();
  // The address bar no longer carries the token.
  expect(page.url()).not.toContain(token);
  await page.getByLabel('Dein Name').fill(LENA.name);
  await page.getByLabel('Passwort', { exact: true }).fill(LENA.password);
  await page.getByRole('button', { name: 'Einladung annehmen' }).click();

  await expect(
    page.getByRole('heading', { level: 1, name: 'Zwei-Faktor-Anmeldung einrichten' }),
  ).toBeVisible();
  lena.secret = await readKey(page);
  await page.getByLabel('Code aus der App').fill(await freshCode(lena.secret));
  await page.getByRole('button', { name: 'Code bestätigen' }).click();
  await page.getByLabel('Ich habe die Codes sicher abgelegt.').check();
  await page.getByRole('button', { name: 'Weiter zu BillJack' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();

  // The token is in the path of the preview call only, never in a query.
  expect(urls.filter((url) => url.includes('token='))).toEqual([]);
  expect(urls.some((url) => url.includes(`/invitations/${token}`))).toBe(true);

  // What the role may see and do is the story of rights.spec.ts, on the real pages.
  await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible();
  await context.close();
});

test('forgot password answers the same for every address; a wrong link token is refused and not leaked', async ({
  browser,
}) => {
  // The reset mail is sealed in the job queue and the stored token is hashed, so the e2e stack
  // cannot read a real link: the success path is covered by the API integration test and by
  // ResetPasswordPage.test.tsx; here the browser side with a token that does not exist.
  const context = await browser.newContext();
  const page = await context.newPage();
  const urls: string[] = [];
  page.on('request', (request) => urls.push(request.url()));
  for (const email of [LENA.email, 'niemand@billjack.example']) {
    await page.goto('/forgot-password');
    await page.getByLabel('E-Mail-Adresse').fill(email);
    await page.getByRole('button', { name: 'Link senden' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Schau in dein Postfach' }),
    ).toBeVisible();
  }

  const token = 'falscher-token-0123456789';
  await page.goto(`/reset-password#token=${token}`);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Neues Passwort festlegen' }),
  ).toBeVisible();
  expect(page.url()).not.toContain(token);
  const fresh = 'ein dritter erfundener Satz 3';
  await page.getByLabel('Neues Passwort', { exact: true }).fill(fresh);
  await page.getByLabel('Passwort wiederholen').fill(fresh);
  await page.getByRole('button', { name: 'Passwort speichern' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Link abgelaufen' })).toBeVisible();
  expect(urls.filter((url) => url.includes(token))).toEqual([]);
  await context.close();
});

test('a reset page without a valid token says so', async ({ page }) => {
  await page.goto('/reset-password');
  await expect(page.getByRole('heading', { level: 1, name: 'Link abgelaufen' })).toBeVisible();
  await page.goto('/invitation#nicht-gueltig-12345');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Einladung nicht mehr gültig' }),
  ).toBeVisible();
});

test('account: sensitive change asks to confirm, then repeats the call; devices are listed', async ({
  page,
}) => {
  await page.goto('/sign-in');
  await signInWithRecoveryCode(page, 4);
  await page.goto('/account');
  await expect(
    page.getByRole('list', { name: 'Geräte und Sitzungen' }).getByText('Dieses Gerät'),
  ).toBeVisible();

  // A sign-in counts as a fresh confirmation for 10 minutes, so the API would not ask yet. The
  // first change is therefore answered with the API's own "confirm first" error (same body), the
  // dialog and `session/reauth` are real, and the repeat reaches the real API.
  const changed: string[] = [];
  await page.route('**/api/v1/session/password', async (route) => {
    changed.push(route.request().method());
    if (changed.length === 1) {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({
          error: {
            code: 'REAUTHENTICATION_REQUIRED',
            message: 'Confirm your password and second factor',
            requestId: 'e2e-simulated',
          },
        }),
      });
      return;
    }
    await route.continue();
  });
  const next = 'ein vierter erfundener Satz 4';
  await page.getByLabel('Aktuelles Passwort').fill(OWNER.password);
  await page.getByLabel('Neues Passwort', { exact: true }).fill(next);
  await page.getByLabel('Passwort wiederholen').fill(next);
  await page.getByRole('button', { name: 'Passwort ändern' }).click();
  const dialog = page.getByRole('dialog', { name: 'Bestätige, dass du es bist' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Passwort').fill(OWNER.password);
  await dialog.getByLabel('Code').fill(await freshCode(state.secret));
  await dialog.getByRole('button', { name: 'Bestätigen' }).click();
  await expect(page.getByText('Passwort geändert').first()).toBeVisible();
  // Exactly twice: the call that was refused, and its single repeat.
  expect(changed).toEqual(['POST', 'POST']);
  OWNER.password = next;
});

test('a session that ends while working shows "Sitzung abgelaufen" and returns afterwards', async ({
  page,
  context,
}) => {
  await page.goto('/sign-in');
  await signInWithRecoveryCode(page, 5);
  await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();
  await context.clearCookies();
  // The overview reads its data again by itself now and then, so the session may end before the
  // next click; whichever call comes first ends it. A click that finds the page gone is fine.
  await page
    .getByRole('link', { name: 'Rechnungen', exact: true })
    .click({ timeout: 2_000 })
    .catch(() => undefined);
  await expect(page).toHaveURL(/\/sign-in\?reason=expired(&redirect=|$)/);
  await expect(page.getByText('Deine Sitzung ist abgelaufen.')).toBeVisible();
  await expect(page.getByLabel('E-Mail-Adresse')).toHaveValue(OWNER.email);
});

test('command palette: Ctrl+K opens, Escape closes, focus returns; the shell does not overflow', async ({
  page,
}) => {
  await page.goto('/sign-in');
  await signInWithRecoveryCode(page, 6);
  await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();

  for (const [width, height] of [
    [1440, 900],
    [1280, 800],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    // The layout follows the viewport a moment later (the navigation turns into a drawer), so
    // wait for the settled state instead of measuring right after the resize.
    await expect
      .poll(
        () =>
          page.evaluate<number>(
            'document.documentElement.scrollWidth - document.documentElement.clientWidth',
          ),
        { message: `${String(width)} px` },
      )
      .toBeLessThanOrEqual(0);
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  const search = page.getByRole('button', { name: /Suchen/ }).first();
  // The column was replaced by the viewport change; wait for the new one before focusing it.
  await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible();
  await search.focus();
  await expect(search).toBeFocused();
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: 'Befehle und Navigation' });
  await expect(dialog).toBeVisible();
  await page.getByRole('combobox').fill('Profil');
  await expect(page.getByRole('option', { name: /Profil und Sicherheit/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(search).toBeFocused();

  // Narrow: the navigation is a drawer.
  await page.setViewportSize({ width: 390, height: 844 });
  // While the drawer is open the page behind it is hidden from the accessibility tree.
  const open = page.getByRole('button', { name: 'Navigation öffnen', includeHidden: true });
  await expect(open).toHaveAttribute('aria-expanded', 'false');
  await open.click();
  await expect(open).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('dialog', { name: 'Navigation' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
});
