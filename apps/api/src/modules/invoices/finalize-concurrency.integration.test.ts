// R-NUM-01: fifty drafts finalized at the same time get fifty consecutive numbers – no gap, no
// number twice. Each request runs in its own transaction; the number range serializes them.
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  createContact,
  finalize,
  organization,
  readInvoice,
  readyDraft,
  setUpCompany,
  startInvoicesBed,
  type InvoicesBed,
} from './testing.ts';

let t: InvoicesBed;

beforeAll(async () => {
  t = await startInvoicesBed();
  await setUpCompany(t, t.bed.workspaces.a);
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

const sequenceOf = (number: string): number => Number(/(\d+)$/.exec(number)?.[1]);

it('R-NUM-01: 50 parallel finalizations → 50 consecutive numbers', async () => {
  const contact = await createContact(t, t.bed.workspaces.a, organization());
  const drafts = [];
  for (let i = 0; i < 50; i += 1) drafts.push(await readyDraft(t, t.sessions.owner, contact.id));

  // Separate HTTP requests, each with its own transaction – not one `ctx.db`.
  const responses = await Promise.all(drafts.map((draft) => finalize(t, t.sessions.owner, draft)));
  const invoices = await Promise.all(responses.map((response) => readInvoice(response)));
  const numbers = invoices.map((invoice) => invoice.number ?? '');
  expect(new Set(numbers).size).toBe(50);
  const sequence = numbers.map(sequenceOf).sort((x, y) => x - y);
  const first = sequence[0] ?? 0;
  expect(sequence).toEqual(Array.from({ length: 50 }, (_, i) => first + i));

  const stored = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
    ctx.db
      .select({ number: schema.invoices.number })
      .from(schema.invoices)
      .where(eq(schema.invoices.status, 'open')),
  );
  expect(stored.map((row) => row.number).sort()).toEqual([...numbers].sort());
}, 120_000);
