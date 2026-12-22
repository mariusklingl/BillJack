// The screenshots of the documentation and the website, taken on the demo data (run:
// `pnpm --filter @billjack/e2e screenshots`). One test fills the demo data, one prepares the
// settings a picture needs (mail box, AI, token), then every motif is taken in the sizes below.
// The clock of the browser is fixed, so no picture carries a time of day; every name, number and
// amount comes from the invented demo data.
//
// SCREENSHOT_DIR=<folder> writes the pictures to <folder>/docs and <folder>/website instead of
// docs/screenshots and website/public/screens (a trial run that leaves the repository alone).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { DemoClient } from '../../scripts/demo-data/client.ts';
import { inventedIban } from '../../scripts/demo-data/iban.ts';
import { foreignBankCsv } from '../../scripts/demo-data/bank-files.ts';
import { sampleReceiptPdf } from '../../scripts/demo-data/sample-pdf.ts';
import { storageStatePath, readStackSecrets } from '../tests/support/accounts.ts';
import { API_URL, WEB_URL, ensureCompanyReady, ensureMailAccount } from '../tests/support/setup.ts';
import { stackInfo } from '../tests/support/stack-info.ts';
import { OWNER } from '../tests/support/stack.ts';
import { confirmIdentity, ensureBankAccount, previewBankFile } from '../tests/support/ui.ts';

test.describe.configure({ timeout: 900_000 });

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const outputRoot = process.env['SCREENSHOT_DIR'] ? resolve(process.env['SCREENSHOT_DIR']) : null;
const docsFolder = outputRoot ? resolve(outputRoot, 'docs') : resolve(root, 'docs/screenshots');
const websiteFolder = outputRoot
  ? resolve(outputRoot, 'website')
  : resolve(root, 'website/public/screens');
const NOW = new Date('2026-12-15T09:30:00+01:00');
const OWNER_EMAIL = 'jana@nordlicht-webstudio.example';

type Ids = {
  draftInvoice: string;
  openInvoice: string;
  finalizedInvoice: string;
  offer: string;
  receipt: string;
  template: string;
};
let loaded: (Ids & { specialReceipt: string }) | undefined;
const idsFile = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../.cache/run/screenshot-ids.json',
);
/** The ids the picture tests need: kept in a file because a restarted worker forgets variables. */
function state(): Ids & { specialReceipt: string } {
  loaded ??= JSON.parse(readFileSync(idsFile, 'utf8')) as Ids & { specialReceipt: string };
  return loaded;
}
function remember(update: Partial<Ids & { specialReceipt: string }>): void {
  loaded = {
    ...(loaded ?? (existsSync(idsFile) ? state() : ({} as Ids & { specialReceipt: string }))),
    ...update,
  };
  mkdirSync(dirname(idsFile), { recursive: true });
  writeFileSync(idsFile, JSON.stringify(loaded));
}

type Motif = {
  name: string;
  /** Also a picture for the website (`website/public/screens/<name>.png`). */
  website: boolean;
  /** Brings the page into the state of the picture; returns when everything is drawn. */
  show: (page: Page) => Promise<void>;
  /** After everything is drawn: replaces values that change from run to run (token, time). */
  fix?: (page: Page) => Promise<void>;
};

/** Brings the element to the top of its scrolling area (no DOM types in this package). */
const scrollToTop = (element: { scrollIntoView(options: { block: 'start' }): void }): void => {
  element.scrollIntoView({ block: 'start' });
};

/** Waits until the page stopped loading and the fonts are in. */
async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.evaluate('document.fonts.ready.then(() => true)');
  await expect(page.getByText(/^Lädt|wird geladen/).first()).toBeHidden();
  await page.waitForTimeout(250); // the last drawing of charts and the live preview; not a condition of the app
}

/** The page has its title: the page is drawn. (The wording is checked by the journeys.) */
const heading = (page: Page, _name?: string | RegExp) =>
  expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();

const MOTIFS: Motif[] = [
  {
    name: 'dashboard',
    website: true,
    show: async (page) => {
      await page.goto('/');
      await heading(page, 'Übersicht');
    },
  },
  {
    name: 'work-list',
    website: false,
    show: async (page) => {
      await page.goto('/work');
      await heading(page, /Arbeitsliste|Offen|Aufgaben/);
    },
  },
  {
    name: 'invoice-editor',
    website: true,
    show: async (page) => {
      await page.goto(`/invoices/${state().draftInvoice}/edit`);
      await expect(page.getByRole('textbox', { name: 'Betreff' })).toBeVisible();
    },
  },
  {
    name: 'invoice-pdf',
    website: false,
    show: async (page) => {
      await page.goto(`/invoices/${state().finalizedInvoice}`);
      await expect(page.getByRole('link', { name: 'PDF öffnen' })).toBeVisible();
    },
  },
  {
    name: 'allocation',
    website: true,
    show: async (page) => {
      await page.goto('/allocation');
      await heading(page, 'Zuordnung');
    },
  },
  {
    name: 'euer',
    website: true,
    show: async (page) => {
      await page.goto('/reports/euer');
      await heading(page, /Einnahmen-Überschuss-Rechnung|EÜR/);
    },
  },
  {
    name: 'recurring',
    website: true,
    show: async (page) => {
      await page.goto(`/recurring/${state().template}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    },
  },
  {
    name: 'recurring-list',
    website: false,
    show: async (page) => {
      await page.goto('/recurring');
      await heading(page, /Abo|Wiederkehrend/);
    },
  },
  {
    name: 'credit-note',
    website: true,
    show: async (page) => {
      await page.goto(`/invoices/${state().openInvoice}`);
      await page
        .getByRole('button', { name: /Stornieren|Storno/ })
        .first()
        .click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toBeVisible();
      await dialog
        .getByRole('textbox', { name: 'Grund des Stornos' })
        .fill('Auftrag wurde vom Kunden zurückgezogen');
    },
  },
  {
    name: 'quote',
    website: true,
    show: async (page) => {
      await page.goto(`/offers/${state().offer}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    },
  },
  {
    name: 'receipt-editor',
    website: true,
    show: async (page) => {
      await page.goto(`/receipts/${state().receipt}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    },
  },
  {
    name: 'send-dialog',
    website: true,
    show: async (page) => {
      await page.goto(`/invoices/${state().openInvoice}`);
      await page
        .getByRole('button', { name: /E-Mail senden|Senden/ })
        .first()
        .click();
      await expect(page.getByRole('dialog')).toBeVisible();
    },
  },
  {
    name: 'api-settings',
    website: true,
    show: async (page) => {
      await page.goto('/settings/api');
      await heading(page, /API/);
      await expect(page.getByText(/^bj_/)).toBeVisible();
    },
    // The start of the token is random: the picture shows a fixed one.
    fix: async (page) => {
      await page.evaluate(`(() => {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          node.textContent = node.textContent.replace(/^bj_[A-Za-z0-9_-]+/, 'bj_demo4711');
        }
      })()`);
    },
  },
  {
    name: 'ai-settings',
    website: false,
    show: async (page) => {
      await page.goto('/settings/ai');
      await heading(page, /KI/);
      await expect(page.getByText(/Verbindung geprüft/).first()).toBeVisible();
    },
    fix: async (page) => {
      // The own address of the page is the loopback address of the test provider: the picture
      // shows the field empty, as it is with the provider itself. (Display only, nothing is saved.)
      await page.getByRole('textbox', { name: 'Eigene Adresse' }).evaluate((input) => {
        (input as unknown as { value: string }).value = '';
      });
      // The time of the last connection test is the time of the run: the picture shows a fixed one.
      await page.evaluate(`(() => {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          node.textContent = node.textContent.replace(/\\d{2}\\.\\d{2}\\.\\d{2}, \\d{2}:\\d{2}/, '15.12.26, 09:30');
        }
      })()`);
    },
  },
  {
    name: 'assets',
    website: false,
    show: async (page) => {
      await page.goto('/assets');
      await heading(page, /Anlage/);
    },
  },
  {
    name: 'bank-coverage',
    website: false,
    show: async (page) => {
      await page.goto('/bank/imports');
      await expect(page.getByRole('region', { name: 'Abdeckung der Kontoauszüge' })).toBeVisible();
    },
  },
  {
    name: 'invoices',
    website: false,
    show: async (page) => {
      await page.goto('/invoices');
      await heading(page);
      await expect(page.getByRole('row').nth(3)).toBeVisible();
    },
  },
  {
    name: 'contacts',
    website: false,
    show: async (page) => {
      await page.goto('/contacts');
      await heading(page);
      await expect(page.getByRole('row').nth(3)).toBeVisible();
    },
  },
  {
    name: 'dunning',
    website: false,
    show: async (page) => {
      await page.goto('/dunning');
      await heading(page);
      // "Alle" shows the invoice whose reminder deadline still runs next to the one that is due.
      await page.getByText('Alle', { exact: true }).first().click();
      await expect(page.getByText(/Frist läuft bis/)).toBeVisible();
      await expect(page.getByRole('row').nth(2)).toBeVisible();
    },
  },
  {
    name: 'tax-reserve',
    website: false,
    show: async (page) => {
      await page.goto('/settings/tax');
      await heading(page);
    },
  },
  {
    name: 'year-end',
    website: false,
    show: async (page) => {
      await page.goto('/reports/year-end');
      await heading(page);
      await expect(page.getByText(/^Jahresabschluss 2026$/).first()).toBeVisible();
    },
  },
  {
    name: 'export',
    website: false,
    show: async (page) => {
      await page.goto('/settings/export');
      await heading(page);
      await expect(page.getByRole('button', { name: 'Herunterladen' }).first()).toBeVisible();
      // The tax adviser's section and the list of the archives below it.
      await page.getByRole('heading', { name: 'Für die Steuerberatung' }).evaluate(scrollToTop);
    },
  },
  {
    name: 'search',
    website: false,
    show: async (page) => {
      await page.goto('/');
      await heading(page, 'Übersicht');
      await page.keyboard.press('Control+k');
      const dialog = page.getByRole('dialog', { name: 'Befehle und Navigation' });
      await dialog.getByRole('combobox').fill('Hafenlicht');
      await expect(dialog.getByRole('option').first()).toBeVisible();
    },
  },
];

// Pictures that need a state of their own, made once before the loop.
const SPECIAL: Motif[] = [
  {
    name: 'receipt-ai',
    website: true,
    show: async (page) => {
      await page.goto(`/receipts/${state().specialReceipt}`);
      await expect(page.getByText('Quelle: KI')).toBeVisible();
    },
  },
  {
    name: 'bank-import-mapping',
    website: false,
    show: async (page) => {
      await ensureBankAccount(page, MAPPING_ACCOUNT);
      await previewBankFile(page, MAPPING_ACCOUNT.name, {
        name: 'fremdbank-dezember.csv',
        mimeType: 'text/csv',
        content: foreignBankCsv(
          [
            {
              date: '2026-12-02',
              name: 'Hafenlicht Verlag GmbH',
              reference: 'Rechnung RE-1001',
              cents: 45000,
            },
            {
              date: '2026-12-04',
              name: 'Pixelwerk Software AG',
              reference: 'Beleg PI-121',
              cents: -2400,
            },
            {
              date: '2026-12-09',
              name: 'Kornblume Naturkost',
              reference: 'Rechnung RE-1018',
              cents: 19000,
            },
          ],
          MAPPING_ACCOUNT.iban,
        ),
      });
      await expect(page.getByRole('list', { name: 'Schritte des Imports' })).toContainText(
        'Spalten zuordnen',
      );
      await page.getByRole('combobox', { name: 'Gegenpartei', exact: true }).click();
      await page.getByRole('option', { name: 'Zahlungspartner', exact: true }).click();
      await page.getByRole('list', { name: 'Schritte des Imports' }).scrollIntoViewIfNeeded();
    },
    fix: async (page) => {
      // On the phone the toggle with the long labels is the subject: bring it into the picture.
      if ((page.viewportSize()?.width ?? 1440) < 600) {
        await page.getByText('Betrag steht', { exact: true }).evaluate(scrollToTop);
        await page.evaluate('window.scrollBy(0, -80)');
      }
    },
  },
  {
    name: 'data-import',
    website: false,
    show: async (page) => {
      await page.goto('/settings/migration');
      await expect(page.getByRole('heading', { level: 1, name: 'Datenübernahme' })).toBeVisible();
      // The first upload field of the page is the one for contacts.
      await page.locator('input[type=file]').first().setInputFiles({
        name: 'kontakte-altsystem.csv',
        mimeType: 'text/csv',
        buffer: LEGACY_CONTACTS_CSV,
      });
      const mapper = page.getByRole('group', { name: 'Datei', exact: true });
      await expect(mapper).toBeVisible();
      for (const [field, column] of [
        ['Firma', 'Kundschaft'],
        ['PLZ', 'Postleitzahl'],
        ['Ort', 'Standort'],
        ['E-Mail', 'Elektropost'],
        ['Telefon', 'Rufnummer'],
      ] as const) {
        await page.getByRole('combobox', { name: field, exact: true }).click();
        await page.getByRole('option', { name: new RegExp(`^${column}`) }).click();
      }
      await page.getByRole('combobox', { name: 'Straße, Spalte 1' }).click();
      await page.getByRole('option', { name: /^Anschrift/ }).click();
      await page.evaluate('document.activeElement?.blur()');
      // The first fields of the assignment at the top of the picture.
      await page.getByText('Firma', { exact: true }).first().evaluate(scrollToTop);
    },
  },
];
const LEGACY_CONTACTS_CSV = Buffer.from(
  [
    'Kundschaft;Anschrift;Postleitzahl;Standort;Elektropost;Rufnummer',
    'Möwenpost Versand GmbH;Kaistraße 18;20457;Hamburg;kontakt@moewenpost.billjack.example;040 5550141',
    'Studio Brandung;Strandweg 4;23570;Lübeck;hallo@studio-brandung.billjack.example;0451 5550177',
    'Tischlerei Eichenholz;Werftstraße 9;24143;Kiel;buero@eichenholz.billjack.example;0431 5550123',
    'Café Leuchtfeuer;Hafentreppe 2;18055;Rostock;info@leuchtfeuer.billjack.example;0381 5550166',
    '',
  ].join('\n'),
  'utf8',
);
const MAPPING_ACCOUNT = {
  name: 'Fremdbank (Beispiel)',
  iban: inventedIban(5_000_000_005),
  format: 'CSV (eigene Zuordnung)' as const,
};

const VARIANTS = [
  { suffix: '-1440', width: 1440, height: 1000, dark: false, folder: 'docs' },
  { suffix: '-1440-dark', width: 1440, height: 1000, dark: true, folder: 'docs' },
  { suffix: '-narrow', width: 390, height: 844, dark: false, folder: 'docs' },
  { suffix: '-narrow-dark', width: 390, height: 844, dark: true, folder: 'docs' },
  { suffix: '', width: 1600, height: 1000, dark: false, folder: 'website' },
  { suffix: '-dark', width: 1600, height: 1000, dark: true, folder: 'website' },
] as const;

const skipped: string[] = [];

async function takeAll(browser: Browser, motif: Motif): Promise<string[]> {
  const written: string[] = [];
  for (const variant of VARIANTS) {
    if (variant.folder === 'website' && !motif.website) continue;
    const context = await browser.newContext({
      storageState: storageStatePath('owner'),
      viewport: { width: variant.width, height: variant.height },
      colorScheme: variant.dark ? 'dark' : 'light',
      locale: 'de-DE',
      timezoneId: 'Europe/Berlin',
      reducedMotion: 'reduce',
      baseURL: WEB_URL,
    });
    await context.addInitScript(
      `window.localStorage.setItem('billjack.theme', '${variant.dark ? 'dark' : 'light'}')`,
    );
    const page = await context.newPage();
    await page.clock.setFixedTime(NOW);
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) {
        errors.push(message.text());
      }
    });
    const phoneNotice = page.getByRole('heading', { name: 'Am Telefon nicht vorgesehen' });
    try {
      await motif.show(page);
    } catch (error) {
      if (variant.width < 600 && (await phoneNotice.count()) > 0) {
        skipped.push(`${motif.name}${variant.suffix}`);
        await context.close();
        continue;
      }
      throw new Error(`${motif.name}${variant.suffix}: ${String(error)}`, { cause: error });
    }
    await settle(page);
    await motif.fix?.(page);
    if (variant.width < 600 && new URL(page.url()).pathname.startsWith('/settings/')) {
      // On the phone the list of the settings comes first: show the content of the page instead.
      if (motif.name !== 'export' && motif.name !== 'data-import') {
        await page.locator('main h2').first().evaluate(scrollToTop);
        await page.evaluate('window.scrollBy(0, -70)');
      }
    }
    const file =
      variant.folder === 'website'
        ? resolve(websiteFolder, `${motif.name}${variant.suffix}.png`)
        : resolve(docsFolder, `${motif.name}${variant.suffix}.png`);
    mkdirSync(dirname(file), { recursive: true });
    await page.screenshot({ path: file, animations: 'disabled', caret: 'hide' });
    written.push(file);
    expect(errors, `console errors on ${motif.name}${variant.suffix}`).toEqual([]);
    await context.close();
  }
  return written;
}

test.describe('preparation', () => {
  test.describe.configure({ mode: 'serial' });

  // First, while the queue of the worker is still empty: the AI reads the receipt within seconds.
  test('the settings a picture needs are prepared', async ({ browser }) => {
    const context = await browser.newContext({
      storageState: storageStatePath('owner'),
      baseURL: WEB_URL,
    });
    const page = await context.newPage();
    await ensureCompanyReady(page);
    await ensureMailAccount(page);

    // The API token (shown once; the list keeps name and rights).
    await page.goto('/settings/api');
    await page.getByRole('button', { name: 'Token erstellen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Token erstellen' });
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Abrechnungs-Skript');
    await dialog.getByRole('button', { name: 'Erstellen' }).click();
    const shown = page.getByRole('dialog').filter({ hasText: /bj_/ });
    await confirmIdentity(page, shown);
    await expect(shown).toBeVisible();
    await shown
      .getByRole('button', { name: /Schließen|Fertig/ })
      .first()
      .click();
    await expect(shown).toBeHidden();

    // The AI: the built-in test provider, receipt reading on.
    await page.goto('/settings/ai');
    // The address first: a new address drops a stored key.
    await page.getByRole('textbox', { name: 'Eigene Adresse' }).fill(stackInfo().fakeAiUrl);
    const toggle = page.getByRole('switch', { name: /^Belege mit KI lesen/ });
    await toggle.check();
    await page.getByRole('button', { name: 'Speichern', exact: true }).click();
    const consent = page.getByRole('alertdialog', { name: 'Daten an den KI-Anbieter senden?' });
    await expect(consent).toBeVisible();
    await consent.getByRole('button', { name: 'Zustimmen und speichern' }).click();
    await expect(toggle).toBeChecked();
    await page
      .getByRole('textbox', { name: 'API-Schlüssel' })
      .fill('sk-ant-erfunden-nur-fuer-den-test-0000');
    await page.getByRole('button', { name: 'Schlüssel speichern' }).click();
    const saved = page.getByText('Schlüssel gespeichert', { exact: true });
    await confirmIdentity(page, saved);
    await expect(saved).toBeVisible();
    await page.getByRole('button', { name: 'Verbindung testen' }).click();
    await expect(page.getByText('Verbindung funktioniert', { exact: true })).toBeVisible();

    // A receipt the AI has read: the suggestion stays a suggestion (not taken over).
    await page.goto('/receipts');
    await page
      .locator('input[type=file]')
      .first()
      .setInputFiles({
        name: 'servermiete.pdf',
        mimeType: 'application/pdf',
        buffer: sampleReceiptPdf({
          supplier: 'Wolkenhost GmbH',
          number: 'WH-2026-0412',
          date: '2026-12-14',
          grossCents: 2990,
          description: 'Webhosting und Domain',
          recipient: ['Nordlicht Webstudio', 'Jana Petersen', 'Speicherweg 3', '24103 Kiel'],
          lineCount: 2,
        }),
      });
    await expect(page).toHaveURL(/\/receipts\/[0-9a-f-]{36}$/);
    await expect(page.getByText('Quelle: KI')).toBeVisible({ timeout: 45_000 });
    remember({ specialReceipt: /receipts\/([0-9a-f-]{36})$/.exec(page.url())?.[1] ?? '' });

    await context.close();
  });

  test('the demo data are filled', async () => {
    const secrets = readStackSecrets();
    execFileSync('node', ['scripts/demo-seed.ts'], {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...process.env,
        DEMO_API_URL: API_URL,
        DEMO_ORIGIN: WEB_URL,
        DEMO_EMAIL: OWNER_EMAIL,
        DEMO_PASSWORD: secrets.ownerPassword,
        DEMO_TOTP_SECRET: secrets.ownerSecret,
        DEMO_CONFIRM: OWNER.workspaceName,
      },
    });
    const api = new DemoClient(API_URL, WEB_URL, {
      email: OWNER_EMAIL,
      password: secrets.ownerPassword,
      totpSecret: secrets.ownerSecret,
    });
    await api.signIn();
    type Row = { id: string; status: string; isOverdue?: boolean; number: string | null };
    const invoices = await api.all<Row>('/invoices?limit=100');
    const draft = invoices.find((row) => row.status === 'draft');
    const open = invoices.filter((row) => row.status === 'open' && row.number !== null);
    const paid = invoices.find((row) => row.status === 'paid');
    const offers = await api.all<{ id: string; status: string }>('/offers?limit=50');
    const receipts = await api.all<{ id: string; status: string }>('/receipts?limit=100');
    const templates = await api.all<{ id: string; subject: string }>('/recurring?limit=10');
    expect(draft && open[0] && paid && offers[0] && receipts[0] && templates[0]).toBeTruthy();
    remember({
      draftInvoice: draft!.id,
      openInvoice: open[open.length - 1]!.id,
      finalizedInvoice: paid!.id,
      offer: (offers.find((o) => o.status === 'open') ?? offers[0]!).id,
      receipt: (receipts.find((r) => r.status === 'finalized') ?? receipts[0]!).id,
      template: (templates.find((t) => t.subject === 'Wartungsvertrag Webseite') ?? templates[0]!)
        .id,
    });
  });
});

// The export page shows a finished archive: built here after the demo data are in.
test.describe('export', () => {
  test('an export is built so the page has something to show', async ({ browser }) => {
    test.setTimeout(300_000);
    const context = await browser.newContext({
      storageState: storageStatePath('owner'),
      baseURL: WEB_URL,
    });
    const page = await context.newPage();
    await page.goto('/settings/export');
    await page.getByRole('button', { name: 'Gesamtexport erstellen' }).click();
    await confirmIdentity(page, page.getByText('Export gestartet', { exact: true }));
    await expect(page.getByText('Export gestartet', { exact: true })).toBeVisible();
    const started = await page.request.post('/api/v1/export/tax-year', {
      data: { year: 2026 },
      headers: { Origin: WEB_URL },
    });
    expect(started.ok()).toBe(true);
    await expect
      .poll(
        async () => {
          const jobs = (await (await page.request.get('/api/v1/export/jobs')).json()) as {
            items: { status: string }[];
          };
          return jobs.items.filter((job) => job.status === 'done').length;
        },
        { timeout: 240_000, intervals: [1_000, 2_000] },
      )
      .toBe(2);
    await context.close();
  });
});

// The search comes last: the index is filled by events, which the workers deliver one by one.
const ordered = [
  ...MOTIFS.filter((motif) => motif.name !== 'search'),
  ...SPECIAL,
  ...MOTIFS.filter((motif) => motif.name === 'search'),
];
test.describe('motifs', () => {
  // A motif that fails does not stop the others.
  test.describe.configure({ mode: 'default' });
  for (const motif of ordered) {
    test(`screenshot: ${motif.name}`, async ({ browser }) => {
      test.setTimeout(150_000);
      const files = await takeAll(browser, motif);
      expect(files.length + skipped.length).toBeGreaterThan(0);
    });
  }
});
