// R-MAHN-01 against a real PostgreSQL: a new invoice to a customer who is no business starts with
// the notice of § 286 Abs. 3 BGB in its footer – the workspace's own text
// if there is one. A business gets none, and existing drafts are never changed. Invented data.
import { DEFAULT_CONSUMER_DEFAULT_NOTICE, invoiceContactDefaultsSchema } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getTextTemplate } from '../settings/public.ts';
import {
  createContact,
  organization,
  person,
  readInvoice,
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

const footer = () =>
  t.bed.inWorkspace(
    t.bed.workspaces.a,
    async (ctx) => (await getTextTemplate(ctx, 'invoice_footer'))?.body ?? null,
  );

const newDraft = async (contactId?: string) =>
  readInvoice(
    await t.call('POST', '', {
      session: t.sessions.owner,
      body: contactId === undefined ? {} : { contactId },
    }),
    201,
  );

describe('R-MAHN-01: the notice on default for customers who are no business', () => {
  it('R-MAHN-01: a new invoice to a private customer has the notice below the default footer', async () => {
    const consumer = await createContact(
      t,
      t.bed.workspaces.a,
      person({ firstName: 'Mira', lastName: 'Sommer', isBusiness: false }),
    );
    const draft = await newDraft(consumer.id);
    const base = await footer();
    expect(draft.footerText).toBe(
      base === null
        ? DEFAULT_CONSUMER_DEFAULT_NOTICE
        : `${base}\n\n${DEFAULT_CONSUMER_DEFAULT_NOTICE}`,
    );
    expect(draft.footerText).toContain('§ 286 Abs. 3 BGB');

    const defaults = invoiceContactDefaultsSchema.parse(
      await (
        await t.call('GET', `/contact-defaults?contactId=${consumer.id}`, {
          session: t.sessions.owner,
        })
      ).json(),
    );
    expect(defaults.consumerNotice).toEqual({
      text: DEFAULT_CONSUMER_DEFAULT_NOTICE,
      applies: true,
    });
  });

  it('R-MAHN-01: a business and a draft without contact get the footer alone', async () => {
    const business = await createContact(t, t.bed.workspaces.a, organization());
    expect((await newDraft(business.id)).footerText).toBe(await footer());
    expect((await newDraft()).footerText).toBe(await footer());
  });

  it('R-MAHN-01: the workspace words the notice itself; existing drafts stay as they are', async () => {
    const consumer = await createContact(
      t,
      t.bed.workspaces.a,
      person({ firstName: 'Lena', lastName: 'Brandt', isBusiness: false }),
    );
    const before = await newDraft(consumer.id);
    const own =
      'Zahlst du nicht binnen 30 Tagen nach Fälligkeit, bist du in Verzug (§ 286 Abs. 3 BGB).';
    await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db
        .update(schema.textTemplates)
        .set({ body: own })
        .where(
          and(
            eq(schema.textTemplates.kind, 'consumer_default_notice'),
            eq(schema.textTemplates.isDefault, true),
          ),
        ),
    );
    const after = await newDraft(consumer.id);
    expect(after.footerText).toContain(own);
    expect(after.footerText).not.toContain(DEFAULT_CONSUMER_DEFAULT_NOTICE);
    const reread = await readInvoice(
      await t.call('GET', `/${before.id}`, { session: t.sessions.owner }),
    );
    expect(reread.footerText).toBe(before.footerText);
    expect(reread.footerText).toContain(DEFAULT_CONSUMER_DEFAULT_NOTICE);
  });
});
