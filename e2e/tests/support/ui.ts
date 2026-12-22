// Small helpers for the journeys: things a person does on several pages, written once.
import { expect, type Locator, type Page } from '@playwright/test';
import { API_URL, WEB_URL } from '../../playwright.config.ts';
import { readStackSecrets, storageStatePath, type Role } from './accounts.ts';
import type { Guard } from './fixtures.ts';
import { totp } from './totp.ts';
import { request, type APIRequestContext } from '@playwright/test';
import { n26Csv, type BankRow } from '../../../scripts/demo-data/bank-files.ts';
import { inventedIban } from '../../../scripts/demo-data/iban.ts';
export { API_URL, WEB_URL };

/** A short text that differs in every run, so a journey finds its own data among older data. */
export function runId(): string {
  return Date.now().toString(36).slice(-5);
}

/** Today in the time zone of the instance (Europe/Berlin), `YYYY-MM-DD`. */
export function berlinToday(offsetDays = 0): string {
  const date = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(date);
}

/** `2026-12-22` → `22.12.2026` */
export function german(isoDate: string): string {
  return `${isoDate.slice(8, 10)}.${isoDate.slice(5, 7)}.${isoDate.slice(0, 4)}`;
}

/** `1.234,56 €` → 123456 (also with a plus or minus sign and a narrow space). */
export function cents(text: string): number {
  const match = /([-+−])?\s*(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})/.exec(text.replace(/\s/g, ' '));
  if (!match) throw new Error(`no amount in "${text}"`);
  const value = Number(`${(match[2] ?? '').replaceAll('.', '')}${match[3] ?? ''}`);
  return match[1] === '-' || match[1] === '−' ? -value : value;
}

/** The API as a signed-in role – to prepare or check data behind the browser. */
export async function apiAs(role: Role): Promise<APIRequestContext> {
  return request.newContext({
    baseURL: WEB_URL,
    storageState: storageStatePath(role),
    extraHTTPHeaders: { Origin: WEB_URL },
  });
}

/** An organisation with an invoice address and e-mail; returns the id from the address bar. */
export async function createContact(
  page: Page,
  contact: { name: string; email: string },
): Promise<string> {
  await page.goto('/contacts');
  await page.getByRole('button', { name: 'Kontakt anlegen' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Kontakt anlegen' });
  await sheet.getByRole('textbox', { name: 'Name', exact: true }).fill(contact.name);
  await sheet.getByRole('textbox', { name: 'Straße und Nr. 1' }).fill('Kaistraße 4');
  await sheet.getByRole('textbox', { name: 'PLZ 1' }).fill('20457');
  await sheet.getByRole('textbox', { name: 'Ort 1' }).fill('Hamburg');
  await sheet.getByRole('textbox', { name: 'Angabe 1', exact: true }).fill(contact.email);
  await sheet.getByRole('button', { name: 'Kontakt anlegen' }).click();
  await expect(page).toHaveURL(/\/contacts\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1, name: contact.name })).toBeVisible();
  return /contacts\/([0-9a-f-]{36})$/.exec(page.url())?.[1] ?? '';
}

export type DraftItem = { title: string; quantity: string; price: string };

/** Opens a new invoice draft, fills recipient, subject and items; stays in the editor. */
export async function fillInvoiceDraft(
  page: Page,
  draft: {
    contact: string;
    subject: string;
    items: readonly DraftItem[];
    serviceDate?: string;
    /** `YYYY-MM-DD`; default: today. */
    invoiceDate?: string;
    termDays?: string;
  },
): Promise<void> {
  await page.goto('/invoices/new');
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\/edit$/, { timeout: 15_000 });
  await page.getByRole('combobox', { name: 'Kontakt' }).click();
  // The list shows only the first contacts; typing narrows it down.
  await page.keyboard.type(draft.contact);
  await page.getByRole('option', { name: new RegExp(`^${draft.contact}`) }).click();
  await page.getByRole('textbox', { name: 'Betreff' }).fill(draft.subject);
  for (const [index, item] of draft.items.entries()) {
    await page.getByRole('button', { name: 'Position hinzufügen' }).click();
    const nth = index + 1;
    await page.getByRole('textbox', { name: `Position ${String(nth)} Leistung` }).fill(item.title);
    await page.getByRole('textbox', { name: `Position ${String(nth)} Menge` }).fill(item.quantity);
    const price = page.getByRole('textbox', { name: `Position ${String(nth)} Preis` });
    await price.fill(item.price);
    // The price is read when the field is left.
    await price.blur();
  }
  await page
    .getByRole('textbox', { name: 'Leistungsdatum' })
    .fill(german(draft.serviceDate ?? draft.invoiceDate ?? berlinToday()));
  if (draft.invoiceDate) {
    await page.getByRole('textbox', { name: 'Rechnungsdatum' }).fill(german(draft.invoiceDate));
  }
  if (draft.termDays) {
    await page.getByRole('textbox', { name: 'Zahlungsziel in Tagen' }).fill(draft.termDays);
  }
}

/**
 * Festschreiben from the editor; returns the invoice number shown on the detail page. An invoice
 * dated before the latest one asks for a reason (R-RE-08): it is given.
 */
export async function finalizeInvoice(page: Page): Promise<string> {
  await page.getByRole('button', { name: 'Festschreiben …' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Rechnung festschreiben' });
  const confirm = dialog.getByRole('button', { name: 'Festschreiben', exact: true });
  const reason = dialog.getByRole('textbox', { name: /^Warum liegt das Datum vor/ });
  // The check of the draft decides what the dialog asks for: wait for its verdict.
  await expect(
    dialog.getByText('Alles in Ordnung. Du kannst festschreiben.').or(reason),
  ).toBeVisible();
  if ((await reason.count()) > 0) await reason.fill('Leistung wurde früher erbracht und berechnet');
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText(/^RE-\d+$/);
  return (await heading.innerText()).trim();
}

/** Creates a payment account in the bank module unless it exists; the format is the default one. */
export async function ensureBankAccount(
  page: Page,
  account: {
    name: string;
    iban: string;
    format?: 'CAMT.053 · XML (alle Banken)' | 'CSV (eigene Zuordnung)';
  },
): Promise<void> {
  await page.goto('/bank');
  await expect(page.getByRole('heading', { level: 1, name: 'Bank' })).toBeVisible();
  const accounts = page.getByRole('tablist', { name: 'Konten' });
  await expect(accounts).toBeVisible();
  // The tabs come with the accounts: wait for the "Alle" tab, then the account is there or not.
  await expect(accounts.getByRole('tab', { name: 'Alle' })).toBeVisible();
  if ((await accounts.getByRole('tab', { name: account.name, exact: true }).count()) > 0) return;
  // (An empty bank page offers the button twice: in the header and in the empty state.)
  await page.getByRole('button', { name: 'Konto anlegen' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Zahlungskonto anlegen' });
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill(account.name);
  await dialog.getByRole('textbox', { name: 'IBAN' }).fill(account.iban);
  if (account.format) {
    await dialog.getByRole('combobox', { name: 'Importformat' }).click();
    await page.getByRole('option', { name: account.format, exact: true }).click();
  }
  await dialog.getByRole('button', { name: 'Konto anlegen' }).click();
  await expect(dialog).toBeHidden();
}

/** Uploads a bank file for an account and confirms the preview; returns after the result step. */
export async function importBankFile(
  page: Page,
  accountName: string,
  file: { name: string; mimeType: string; content: string },
): Promise<void> {
  await previewBankFile(page, accountName, file);
  await confirmBankImport(page);
}

/** Opens the import, picks the account, uploads the file and shows the preview. */
export async function previewBankFile(
  page: Page,
  accountName: string,
  file: { name: string; mimeType: string; content: string },
): Promise<void> {
  await page.goto('/bank/import');
  const account = page.getByRole('combobox', { name: 'Konto' });
  await expect(account).toBeVisible();
  if (!(await account.innerText()).includes(accountName)) {
    await account.click();
    await page.getByRole('option', { name: accountName, exact: true }).click();
  }
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: file.name, mimeType: file.mimeType, buffer: Buffer.from(file.content) });
  await page.getByRole('button', { name: 'Vorschau anzeigen' }).click();
}

/** Confirms the preview that is on screen and waits for the result. */
export async function confirmBankImport(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^\d+ Bewegung(en)? importieren/ }).click();
  await expect(
    page.getByRole('status').filter({ hasText: /Bewegung(en)? importiert/ }),
  ).toBeVisible();
}

/** The amount in the row "Summe Betriebseinnahmen" (or another row) of the EÜR page, in cents. */
export async function euerRow(page: Page, label: string, year: number): Promise<number> {
  await page.goto(`/reports/euer?year=${String(year)}`);
  await expect(page.getByRole('heading', { level: 1, name: `EÜR ${String(year)}` })).toBeVisible();
  const row = page.getByRole('row', { name: new RegExp(label) }).first();
  await expect(row).toBeVisible();
  const cells = await row.getByRole('cell').allInnerTexts();
  return cents(cells[cells.length - 1] ?? '');
}

export const MAIN_ACCOUNT = { name: 'Geschäftskonto', iban: inventedIban(1_000_000_001) };

/** Puts rows on the main bank account through the N26 import of the interface. */
export async function importRows(page: Page, rows: readonly BankRow[]): Promise<void> {
  await ensureBankAccount(page, MAIN_ACCOUNT);
  await importBankFile(page, MAIN_ACCOUNT.name, {
    name: `umsaetze-${runId()}.csv`,
    mimeType: 'text/csv',
    content: n26Csv(rows, MAIN_ACCOUNT.name),
  });
}

/**
 * Confirms the first suggestion of a movement. `select` opens the allocation page and selects the
 * movement. After an import the suggestions are computed once more in the background; a
 * suggestion that was replaced in that moment is refused (409 ALLOCATION_SUGGESTION_NOT_OPEN, the
 * page says so). A person then looks again and confirms the current one – so does this helper.
 */
export async function confirmFirstSuggestion(
  page: Page,
  guard: Guard,
  select: () => Promise<void>,
): Promise<void> {
  guard.expectResponse(409, /^\/api\/v1\/allocation\/allocations$/);
  for (let attempt = 1; ; attempt += 1) {
    await select();
    const answered = page.waitForResponse(
      (response) =>
        response.url().includes('/allocation/allocations') &&
        response.request().method() === 'POST',
    );
    await page
      .getByRole('region', { name: 'Vorschlag' })
      .getByRole('button', { name: 'Zuordnen', exact: true })
      .first()
      .click();
    const response = await answered;
    if (response.status() < 300) break;
    const body = await response.text();
    const replaced = response.status() === 409 && body.includes('ALLOCATION_SUGGESTION_NOT_OPEN');
    if (!replaced || attempt === 3) expect(response.status(), body).toBeLessThan(300);
  }
  await expect(page.getByText(/zugeordnet/i).first()).toBeVisible();
}

/** Opens the allocation page, selects the movement and accepts the first suggestion. */
export async function acceptSuggestionFor(
  page: Page,
  guard: Guard,
  movement: RegExp,
): Promise<void> {
  await confirmFirstSuggestion(page, guard, async () => {
    await page.goto('/allocation');
    await page
      .getByRole('table', { name: 'Bewegungen zum Zuordnen' })
      .getByRole('row', { name: movement })
      .click();
  });
}

/** A finalized, unpaid invoice for a new customer; returns the number and the customer. */
export async function createFinalizedInvoice(
  page: Page,
  options: {
    customer: string;
    email: string;
    subject: string;
    items: readonly DraftItem[];
    invoiceDate?: string;
    termDays?: string;
  },
): Promise<string> {
  await createContact(page, { name: options.customer, email: options.email });
  await fillInvoiceDraft(page, {
    contact: options.customer,
    subject: options.subject,
    items: options.items,
    ...(options.invoiceDate ? { invoiceDate: options.invoiceDate } : {}),
    ...(options.termDays ? { termDays: options.termDays } : {}),
  });
  return finalizeInvoice(page);
}

/**
 * Answers the "Bestätige, dass du es bist" dialog (password + current code) that guards token,
 * key and similar actions – only if it appears: a confirmation stays valid for 10 minutes, so an
 * earlier step of the same run may already have given it.
 */
export async function confirmIdentity(page: Page, followedBy: Locator): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Bestätige, dass du es bist' });
  await expect(dialog.or(followedBy)).toBeVisible();
  if (!(await dialog.isVisible())) return;
  const secrets = readStackSecrets();
  await dialog.getByRole('textbox', { name: 'Passwort' }).fill(secrets.ownerPassword);
  await dialog.getByRole('textbox', { name: 'Code' }).fill(totp(secrets.ownerSecret, Date.now()));
  await dialog.getByRole('button', { name: 'Bestätigen' }).click();
  await expect(dialog).toBeHidden();
}
