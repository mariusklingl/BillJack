// The weekly letter: switched on, the probe mail reaches the login address (mail catcher). Without
// "Mit Titeln der Einträge" it names only counts – no invoice number, no amount; with it, the
// entries stand there as they do on the work list.
import type { Page } from '@playwright/test';
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';
import { ensureCompanyReady } from '../support/setup.ts';
import { OWNER } from '../support/stack.ts';
import { berlinToday, createFinalizedInvoice, runId } from '../support/ui.ts';
import { mailsTo, type MailDetail } from '../support/mailpit.ts';

test.describe.configure({ mode: 'serial', timeout: 180_000 });
test.use({ storageState: storageStatePath('owner') });

const id = runId();
const state = { number: '' };
const AMOUNT = '777,00';

const PROBE = 'Probe-Mail an mich senden';

/** Sends a probe and waits for the one new mail; the app allows one probe a minute. */
async function probeMail(page: Page): Promise<MailDetail> {
  const before = new Set((await mailsTo(OWNER.email)).map((mail) => mail.ID));
  let fresh: MailDetail | undefined;
  await expect
    .poll(
      async () => {
        const known = await mailsTo(OWNER.email);
        const arrived = known.find((mail) => !before.has(mail.ID));
        if (arrived) {
          const reply = await fetch(
            `${process.env['E2E_MAILPIT_URL'] ?? 'http://127.0.0.1:8025'}/api/v1/message/${arrived.ID}`,
          );
          fresh = (await reply.json()) as MailDetail;
          return true;
        }
        // Not yet there: press the button (again – a refused probe is simply tried once more).
        const button = page.getByRole('button', { name: PROBE });
        if (await button.isEnabled()) await button.click();
        return false;
      },
      { message: 'the probe mail arrives', timeout: 120_000, intervals: [2_000, 5_000, 10_000] },
    )
    .toBe(true);
  if (!fresh) throw new Error('no probe mail');
  return fresh;
}

test('an overdue invoice is there, the letter is switched on without titles', async ({
  page,
  guard,
}) => {
  // A probe within the minute of an earlier one is refused by design (429).
  guard.expectResponse(429, /^\/api\/v1\/digest\/probe$/);
  await ensureCompanyReady(page);
  state.number = await createFinalizedInvoice(page, {
    customer: `Wochenbrief Kunde ${id} GmbH`,
    email: `wochenbrief-${id}@kunde.example`,
    subject: `Projekt ${id}`,
    items: [{ title: 'Beratung', quantity: '1', price: '777' }],
    invoiceDate: berlinToday(-40),
    termDays: '7',
  });
  await page.goto('/profile/notifications');
  const letter = page.getByRole('switch', { name: /^Wochenbrief per E-Mail/ });
  if (!(await letter.isChecked())) await letter.check();
  const titles = page.getByRole('switch', { name: /^Mit Titeln der Einträge/ });
  if (await titles.isChecked()) await titles.uncheck();
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByText(/gespeichert/i).first()).toBeVisible();
});

test('the probe without titles names counts only', async ({ page, guard }) => {
  guard.expectResponse(429, /^\/api\/v1\/digest\/probe$/);
  await page.goto('/profile/notifications');
  const mail = await probeMail(page);
  const text = `${mail.Text}\n${mail.HTML}`;
  expect(mail.Subject).toMatch(/BillJack/);
  expect(text).not.toContain(state.number);
  expect(text).not.toContain(AMOUNT);
  expect(text).toMatch(/überfällig/i);
});

test('with titles the entries are named', async ({ page, guard }) => {
  guard.expectResponse(429, /^\/api\/v1\/digest\/probe$/);
  await page.goto('/profile/notifications');
  const titles = page.getByRole('switch', { name: /^Mit Titeln der Einträge/ });
  await titles.check();
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByText(/gespeichert/i).first()).toBeVisible();
  const mail = await probeMail(page);
  expect(`${mail.Text}\n${mail.HTML}`).toContain(state.number);
});
