// Rights per role on the real pages. Three
// layers, as in the app: the entry is missing, the page says no when the address is typed by
// hand, and the API says no when a call is made anyway.
import { expect, test, type Page } from '@playwright/test';
import { storageStatePath } from './support/accounts.ts';

const DENIED = 'Dafür fehlt dir die Berechtigung.';

/** A call from inside the page, with its cookies and origin – what a script in the page could do. */
async function send(page: Page, method: string, path: string, body: unknown): Promise<number> {
  return page.evaluate(
    async ({ method, path, body }) => {
      const reply = await fetch(path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return reply.status;
    },
    { method, path, body },
  );
}

async function paletteOptions(page: Page, query: string) {
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: 'Befehle und Navigation' });
  await expect(dialog).toBeVisible();
  await page.getByRole('combobox').fill(query);
  return dialog;
}

test.describe('role "Lesen"', () => {
  test.use({ storageState: storageStatePath('readonly') });

  test('sees contacts, products and categories, but no way to create', async ({ page }) => {
    await test.step('contacts: the list and a detail page, without write buttons', async () => {
      await page.goto('/contacts');
      await expect(page.getByRole('heading', { level: 1, name: 'Kontakte' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Kontakt anlegen' })).toHaveCount(0);
      await page.getByRole('row', { name: /Seeblick Werkstätten GmbH/ }).click();
      await expect(
        page.getByRole('heading', { level: 1, name: 'Seeblick Werkstätten GmbH' }),
      ).toBeVisible();
      await expect(page.getByRole('button', { name: 'Bearbeiten' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Archivieren' })).toHaveCount(0);
    });

    await test.step('products: the list, but no create button', async () => {
      await page.goto('/products');
      await expect(page.getByRole('heading', { level: 1, name: 'Produkte' })).toBeVisible();
      await expect(page.getByRole('row', { name: /Hosting-Paket/ })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Produkt anlegen' })).toHaveCount(0);
    });

    await test.step('categories: readable, with the read-only note and no create button', async () => {
      await page.goto('/settings/categories');
      await expect(page.getByRole('heading', { level: 1, name: 'Kategorien' })).toBeVisible();
      await expect(
        page.getByText('Du kannst die Kategorien ansehen, aber nicht ändern.'),
      ).toBeVisible();
      await expect(page.getByRole('button', { name: /^Bearbeiten: / })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Kategorie anlegen' })).toHaveCount(0);
    });

    await test.step('settings: read-only note, no members and no change log in the navigation', async () => {
      await page.goto('/settings/company');
      await expect(
        page.getByText('Du kannst die Einstellungen ansehen, aber nicht ändern.'),
      ).toBeVisible();
      const sections = page.getByRole('navigation', { name: 'Bereiche der Einstellungen' });
      await expect(sections.getByRole('link', { name: 'Unternehmen' })).toBeVisible();
      await expect(sections.getByRole('link', { name: 'Mitglieder' })).toHaveCount(0);
      await expect(sections.getByRole('link', { name: 'Änderungsprotokoll' })).toHaveCount(0);
    });
  });

  test('the command palette offers no "create" command, but still the way to the list', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();
    const dialog = await paletteOptions(page, 'Kontakt');
    await expect(dialog.getByRole('option', { name: /Zu Kontakten/ })).toBeVisible();
    await expect(dialog.getByRole('option', { name: /Kontakt anlegen/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    const products = await paletteOptions(page, 'Produkt');
    await expect(products.getByRole('option', { name: /Zu Produkten/ })).toBeVisible();
    await expect(products.getByRole('option', { name: /Produkt anlegen/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    const members = await paletteOptions(page, 'Mitglieder');
    await expect(members.getByRole('option', { name: /Mitglieder/ })).toHaveCount(0);
  });

  test('typing the address by hand: the page says no', async ({ page }) => {
    await page.goto('/contacts/new');
    await expect(page.getByRole('heading', { name: DENIED })).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Kontakt anlegen' })).toHaveCount(0);
    await page.goto('/products/new');
    await expect(page.getByRole('heading', { name: DENIED })).toBeVisible();
    await page.goto('/settings/members');
    await expect(page.getByRole('heading', { name: DENIED })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mitglied einladen' })).toHaveCount(0);
    await page.goto('/settings/changes');
    await expect(page.getByRole('heading', { name: DENIED })).toBeVisible();
  });

  test('a call from the page is refused by the API (403), reading and the own favourite work', async ({
    page,
  }) => {
    await page.goto('/contacts');
    await expect(page.getByRole('heading', { level: 1, name: 'Kontakte' })).toBeVisible();
    const contact = { kind: 'organization', organizationName: 'Eingeschmuggelt GmbH' };
    expect(await send(page, 'POST', '/api/v1/contacts', contact)).toBe(403);
    expect(
      await send(page, 'POST', '/api/v1/products', { name: 'Eingeschmuggelt', kind: 'service' }),
    ).toBe(403);
    expect(await send(page, 'POST', '/api/v1/categories', { name: 'Eingeschmuggelt' })).toBe(403);
    expect(
      await send(page, 'POST', '/api/v1/workspace/invitations', {
        email: 'x@billjack.example',
        role: 'member',
      }),
    ).toBe(403);
    // Nothing was created.
    await page.reload();
    await expect(page.getByRole('row', { name: /Eingeschmuggelt/ })).toHaveCount(0);

    const own = await page.evaluate(async () => {
      const list = (await (await fetch('/api/v1/categories')).json()) as {
        items: { id: string; name: string; isFavorite: boolean }[];
      };
      const target = list.items.find((item) => item.name === 'Telefon & Internet');
      const reply = await fetch(`/api/v1/categories/${target?.id ?? ''}/favorite`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ favorite: true }),
      });
      const again = (await (await fetch('/api/v1/categories')).json()) as typeof list;
      return {
        status: reply.status,
        favourites: again.items.filter((item) => item.isFavorite).map((item) => item.name),
      };
    });
    expect(own.status).toBe(200);
    // A favourite is personal: the owner's "Hosting & Domains" is not in this member's list.
    expect(own.favourites).toEqual(['Telefon & Internet']);
  });
});

test.describe('role "Mitarbeit"', () => {
  test.use({ storageState: storageStatePath('member') });

  test('creates a contact, but sees neither members nor change log and cannot create a category', async ({
    page,
  }) => {
    await test.step('creates a contact', async () => {
      await page.goto('/contacts');
      await page.getByRole('button', { name: 'Kontakt anlegen' }).first().click();
      const sheet = page.getByRole('dialog', { name: 'Kontakt anlegen' });
      await sheet.getByRole('textbox', { name: 'Name', exact: true }).fill('Wellenreiter Bootsbau');
      await sheet.getByRole('button', { name: 'Kontakt anlegen' }).click();
      await expect(
        page.getByRole('heading', { level: 1, name: 'Wellenreiter Bootsbau' }),
      ).toBeVisible();
      await expect(page.getByText(/Nr\. K-\d+/)).toBeVisible();
    });

    await test.step('the settings navigation lacks members and change log', async () => {
      await page.goto('/settings/company');
      const sections = page.getByRole('navigation', { name: 'Bereiche der Einstellungen' });
      await expect(sections.getByRole('link', { name: 'Kategorien' })).toBeVisible();
      await expect(sections.getByRole('link', { name: 'Mitglieder' })).toHaveCount(0);
      await expect(sections.getByRole('link', { name: 'Änderungsprotokoll' })).toHaveCount(0);
      await page.goto('/settings/members');
      await expect(page.getByRole('heading', { name: DENIED })).toBeVisible();
      await page.goto('/settings/changes');
      await expect(page.getByRole('heading', { name: DENIED })).toBeVisible();
    });

    await test.step('categories: readable, not changeable', async () => {
      await page.goto('/settings/categories');
      await expect(page.getByRole('heading', { level: 1, name: 'Kategorien' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Kategorie anlegen' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Bearbeiten: / })).toHaveCount(0);
      expect(await send(page, 'POST', '/api/v1/categories', { name: 'Eingeschmuggelt' })).toBe(403);
      expect(await send(page, 'GET', '/api/v1/workspace/members', undefined)).toBe(403);
    });
  });
});
