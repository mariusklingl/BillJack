// A subscription runs by itself: a monthly invoice template with "write in stone and send" is
// created; the clock of the worker is set 70 days ahead and the scheduler is started once – the
// worker catches up with the three dates that are due, writes three invoices in stone and sends
// them (three mails reach the mail catcher). Without a clock of its own the app would need three
// months for this. The clock only goes forward and is not set back (the job queue's timers do not
// survive a jump back): this file runs last, and the stack starts with a clock at real time.
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';
import { ensureCompanyReady, ensureMailAccount } from '../support/setup.ts';
import { createContact, runId } from '../support/ui.ts';
import { enqueueJob, setWorkerClockDays } from '../support/stack-info.ts';
import { mailsTo } from '../support/mailpit.ts';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ storageState: storageStatePath('owner') });

const id = runId();
const CUSTOMER = `Abo Kunde ${id} GmbH`;
const EMAIL = `abo-${id}@kunde.example`;
const state = { detail: '' };

test('a monthly subscription is created with the step "write in stone and send"', async ({
  page,
}) => {
  await ensureCompanyReady(page);
  await ensureMailAccount(page);
  await createContact(page, { name: CUSTOMER, email: EMAIL });

  await page.goto('/recurring/new');
  await page.getByRole('combobox', { name: 'Kontakt' }).click();
  await page.getByRole('option', { name: new RegExp(CUSTOMER) }).click();
  await page.getByRole('radio', { name: /^Festschreiben und senden/ }).check();
  await page.getByRole('textbox', { name: 'Betreff' }).fill(`Wartung ${id}`);
  await page.getByRole('textbox', { name: 'Position 1 Leistung' }).fill('Wartungsvertrag Website');
  const price = page.getByRole('textbox', { name: 'Position 1 Preis' });
  await price.fill('80');
  await price.blur();
  await expect(page.getByRole('region', { name: 'Positionen' })).toContainText('80,00');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page).toHaveURL(/\/recurring\/[0-9a-f-]{36}$/);
  state.detail = page.url();
  await expect(page.getByRole('heading', { level: 1, name: `Wartung ${id}` })).toBeVisible();
  await expect(page.getByRole('main')).toContainText(CUSTOMER);
});

test('the clock is set 70 days ahead: three dates are caught up, three invoices are sent', async ({
  page,
}) => {
  setWorkerClockDays(70);
  enqueueJob('recurring.schedule', { kind: 'cron' });

  await expect
    .poll(async () => (await mailsTo(EMAIL)).length, {
      message: 'three invoice mails arrive at the customer',
      timeout: 40_000,
    })
    .toBe(3);

  const subjects = (await mailsTo(EMAIL)).map((mail) => mail.Subject);
  expect(new Set(subjects).size).toBe(3);
  for (const subject of subjects) expect(subject).toMatch(/^Rechnung RE-\d+/);

  await page.goto(state.detail);
  const history = page.getByRole('region', { name: 'Verlauf' });
  await expect(history).toBeVisible();
  await expect(history.getByRole('link', { name: /^RE-\d+$/ })).toHaveCount(3);
});
