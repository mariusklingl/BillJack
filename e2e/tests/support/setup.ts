// Preparations a journey needs on a fresh stack, done like a person would do them in the
// interface – and skipped when they are already there, so every journey file also runs alone.
import { expect, type Page } from '@playwright/test';
import { API_URL, WEB_URL } from '../../playwright.config.ts';

/** The published sample IBAN of the standard (valid check digits). */
export const COMPANY_IBAN = 'DE89 3704 0044 0532 0130 00';
export { API_URL, WEB_URL };

/** Company profile, tax status "Kleinunternehmer" and one account shown on documents. */
export async function ensureCompanyReady(page: Page): Promise<void> {
  await page.goto('/settings/company');
  const form = page.getByRole('form', { name: 'Unternehmen' });
  await expect(form).toBeVisible({ timeout: 15_000 });
  const firm = form.getByRole('textbox', { name: 'Firma', exact: true });
  await expect(firm).toBeVisible();
  // The form fills itself from the server; wait until it did before looking at it.
  await expect
    .poll(
      async () =>
        (await page.getByText('Für Rechnungen fehlt noch etwas').count()) +
        (await firm.inputValue()).length,
    )
    .toBeGreaterThan(0);
  const email = form.getByRole('textbox', { name: 'E-Mail', exact: true });
  const phone = form.getByRole('textbox', { name: 'Telefon', exact: true });
  const missing = (await firm.inputValue()) === '' || (await email.inputValue()) === '';
  if (missing) {
    if ((await firm.inputValue()) === '') {
      await firm.fill('Nordlicht Webstudio');
      await form.getByRole('textbox', { name: 'Inhaber:in' }).fill('Jana Petersen');
      await form.getByRole('textbox', { name: 'Straße und Nr.' }).fill('Beispielweg 1');
      await form.getByRole('textbox', { name: 'PLZ' }).fill('24103');
      await form.getByRole('textbox', { name: 'Ort' }).fill('Kiel');
      await form.getByRole('textbox', { name: 'Steuernummer' }).fill('12/345/67890');
    }
    // E-mail and phone are needed for the XRechnung (the sender data is frozen with the invoice).
    await email.fill('rechnung@nordlicht-webstudio.example');
    await phone.fill('0431 5550100');
    await form.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByText('Unternehmen gespeichert', { exact: true })).toBeVisible();
  }
  if (
    (await page
      .getByRole('table', { name: 'Bankverbindungen' })
      .getByRole('row', { name: /Beispielbank Kiel/ })
      .count()) === 0
  ) {
    await page.getByRole('button', { name: 'Konto hinzufügen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Konto hinzufügen' });
    await dialog.getByRole('textbox', { name: 'Bank' }).fill('Beispielbank Kiel');
    await dialog.getByRole('textbox', { name: 'Kontoinhaber:in' }).fill('Jana Petersen');
    await dialog.getByRole('textbox', { name: 'IBAN' }).fill(COMPANY_IBAN);
    await dialog.getByRole('switch', { name: /Auf Dokumenten zeigen/ }).click();
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByText('Bankverbindung gespeichert', { exact: true })).toBeVisible();
  }

  await page.goto('/settings/tax-status');
  // The page either shows the current status ("Gilt seit …") or offers to set the first one.
  await expect(
    page
      .getByText('Gilt seit')
      .or(page.getByRole('button', { name: 'Steuerstatus festlegen' }))
      .first(),
  ).toBeVisible();
  if ((await page.getByRole('button', { name: 'Steuerstatus festlegen' }).count()) > 0) {
    await page.getByRole('button', { name: 'Steuerstatus festlegen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Steuerstatus ändern' });
    await dialog.getByRole('textbox', { name: 'Gilt ab' }).fill('01.01.2026');
    await dialog.getByRole('radio', { name: /Selbständige Arbeit/ }).check();
    await dialog.getByRole('textbox', { name: 'Grund' }).fill('Aufnahme der Tätigkeit');
    await dialog.getByRole('button', { name: 'Steuerstatus speichern' }).click();
    await expect(page.getByText('Steuerstatus gespeichert', { exact: true })).toBeVisible();
  }
}

/** The mailbox of the workspace points at the mail catcher of the stack (plain SMTP, no login). */
export async function ensureMailAccount(page: Page): Promise<void> {
  await page.goto('/settings/mail');
  await expect(page.getByRole('heading', { level: 1, name: 'E-Mail-Versand' })).toBeVisible();
  const server = page.getByRole('textbox', { name: 'Server' });
  await expect(server).toBeVisible();
  await expect
    .poll(
      async () =>
        (await page.getByText('Noch kein Postfach eingerichtet').count()) +
        (await server.inputValue()).length,
    )
    .toBeGreaterThan(0);
  if ((await server.inputValue()) !== '') return;
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Jana Petersen');
  await page
    .getByRole('textbox', { name: 'E-Mail-Adresse' })
    .fill('rechnung@nordlicht-webstudio.example');
  await server.fill('127.0.0.1');
  await page.getByRole('combobox', { name: 'Verschlüsselung' }).click();
  await page.getByRole('option', { name: 'Keine', exact: true }).click();
  await page.getByRole('textbox', { name: 'Port' }).fill(process.env['E2E_SMTP_PORT'] ?? '1025');
  await page.getByRole('textbox', { name: 'Benutzername' }).fill('e2e');
  await page.getByRole('textbox', { name: 'Passwort' }).fill('e2e-nur-fuer-den-test');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText(/Postfach gespeichert|gespeichert/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Verbindung testen' }).click();
  await expect(
    page.getByText(/Verbindung (steht|ok|erfolgreich)|funktioniert/i).first(),
  ).toBeVisible();
}
