// Second step of the run, after first-start.spec.ts: the owner signs in again with a recovery
// code, invites a "Mitarbeit" and a "Lesen" member through the real invitation flow, and the
// browser state of all three is stored for the flow files. Nothing here is a back door: it is
// the same sign-in and the same invitations a person would use.
import { expect, test } from '@playwright/test';
import { PEOPLE, readStackSecrets, storageStatePath, type Role } from './support/accounts.ts';
import { freshCode, inviteByApi, signedInApi } from './support/stack.ts';

test.setTimeout(120_000);

test('the owner signs in and the state is stored', async () => {
  const secrets = readStackSecrets();
  const owner = await signedInApi(secrets.ownerRecoveryCodes[0] ?? '', secrets.ownerPassword);
  await owner.storageState({ path: storageStatePath('owner') });
  await owner.dispose();
});

const invited = ['member', 'readonly'] as const satisfies readonly Exclude<Role, 'owner'>[];
for (const [index, role] of invited.entries()) {
  const person = PEOPLE[role];
  test(`invitation accepted as "${role}", state stored`, async ({ browser }) => {
    // Each recovery code works once: 0 went to the owner's state above.
    const secrets = readStackSecrets();
    const code = secrets.ownerRecoveryCodes[index + 1] ?? '';
    const owner = await signedInApi(code, secrets.ownerPassword);
    const acceptUrl = await inviteByApi(
      owner,
      secrets.ownerSecret,
      person.email,
      person.role,
      secrets.ownerPassword,
    );
    await owner.dispose();

    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(acceptUrl);
    await page.getByLabel('Dein Name').fill(person.name);
    await page.getByLabel('Passwort', { exact: true }).fill(person.password);
    await page.getByRole('button', { name: 'Einladung annehmen' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Zwei-Faktor-Anmeldung einrichten' }),
    ).toBeVisible();
    await expect(
      page.getByRole('img', { name: 'QR-Code für die Authenticator-App' }),
    ).toBeVisible();
    const groups = await page
      .getByLabel('Einrichtungs-Schlüssel')
      .locator('span')
      .allTextContents();
    await page.getByLabel('Code aus der App').fill(await freshCode(groups.join('')));
    await page.getByRole('button', { name: 'Code bestätigen' }).click();
    await page.getByLabel('Ich habe die Codes sicher abgelegt.').check();
    await page.getByRole('button', { name: 'Weiter zu BillJack' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();
    await context.storageState({ path: storageStatePath(role) });
    await context.close();
  });
}
