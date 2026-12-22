// The write-off limit is a setting of the workspace (R-ZUO-04): 0 switches writing off off, the
// limit is inclusive, and the answer names the limit that applied. Real PostgreSQL; invented data.
import {
  allocationResultSchema,
  allocationWriteoffLimitDetailsSchema,
  DEFAULT_WRITEOFF_LIMIT_CENTS,
  refreshSuggestionsResponseSchema,
  suggestionListResponseSchema,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createCustomer,
  createLine,
  errorOf,
  finalizedInvoice,
  getInvoice,
  readJson,
  setUpCompany,
  startAllocationBed,
  type AllocationBed,
} from './testing.ts';

let t: AllocationBed;
let customer: string;

beforeAll(async () => {
  t = await startAllocationBed();
  await setUpCompany(t, t.bed.workspaces.a);
  customer = await createCustomer(t, t.bed.workspaces.a);
});

afterAll(async () => {
  await t.bed.close();
});

const setLimit = (cents: number) =>
  t.inA((ctx) =>
    ctx.db
      .update(schema.companyProfile)
      .set({ writeoffLimitCents: cents })
      .where(eq(schema.companyProfile.workspaceId, ctx.workspaceId)),
  );

const writeOff = (invoiceId: string) =>
  t.call('POST', '/allocations/close', {
    session: t.sessions.owner,
    body: {
      target: { type: 'invoice', id: invoiceId },
      kind: 'writeoff',
      reason: 'Kleindifferenz',
    },
  });

describe('write-off limit of the settings (R-ZUO-04)', () => {
  it('R-ZUO-04: a workspace that never set the limit gets 1,00 €', async () => {
    expect(DEFAULT_WRITEOFF_LIMIT_CENTS).toBe(100);
    const invoice = await finalizedInvoice(t, customer, 100);
    allocationResultSchema.parse(await readJson(await writeOff(invoice.id), 201));
    expect((await getInvoice(t, invoice.id)).openCents).toBe(0);
  });

  it('R-ZUO-04: limit 0 → writing off is refused, even for 1 cent', async () => {
    await setLimit(0);
    const invoice = await finalizedInvoice(t, customer, 1);

    const response = await writeOff(invoice.id);

    expect(response.status).toBe(422);
    const error = await errorOf(response);
    expect(error.code).toBe('ALLOCATION_WRITEOFF_LIMIT');
    expect(allocationWriteoffLimitDetailsSchema.parse(error.details)).toEqual({
      limitCents: 0,
      restCents: 1,
    });
    expect((await getInvoice(t, invoice.id)).openCents).toBe(1);
  });

  it('R-ZUO-04: limit 500 → 4,99 € is written off', async () => {
    await setLimit(500);
    const invoice = await finalizedInvoice(t, customer, 499);

    allocationResultSchema.parse(await readJson(await writeOff(invoice.id), 201));

    expect(await getInvoice(t, invoice.id)).toMatchObject({ openCents: 0, status: 'paid' });
  });

  it('R-ZUO-04: limit 500 → 5,00 € is still allowed, 5,01 € is refused with the limit', async () => {
    await setLimit(500);
    const exact = await finalizedInvoice(t, customer, 500);
    allocationResultSchema.parse(await readJson(await writeOff(exact.id), 201));

    const above = await finalizedInvoice(t, customer, 501);
    const response = await writeOff(above.id);

    expect(response.status).toBe(422);
    expect(allocationWriteoffLimitDetailsSchema.parse((await errorOf(response)).details)).toEqual({
      limitCents: 500,
      restCents: 501,
    });
    expect((await getInvoice(t, above.id)).openCents).toBe(501);
  });

  it('R-ZUO-04: suggestions use the same limit – a payment 3,00 € short is a near match only within it', async () => {
    const reasonsFor = async (limitCents: number): Promise<string[]> => {
      await setLimit(limitCents);
      const invoice = await finalizedInvoice(t, customer, 20000);
      const line = await createLine(t, {
        amountCents: 19700,
        reference: `${invoice.number ?? ''} abzgl. Gebuehr`,
      });
      refreshSuggestionsResponseSchema.parse(
        await readJson(
          await t.call('POST', '/suggestions/refresh', {
            session: t.sessions.owner,
            body: { transactionIds: [line.id] },
          }),
          200,
        ),
      );
      const { items } = suggestionListResponseSchema.parse(
        await readJson(
          await t.call('GET', `/transactions/${line.id}/suggestions`, {
            session: t.sessions.owner,
          }),
          200,
        ),
      );
      const match = items.find(
        (item) =>
          item.proposal.kind === 'match' &&
          item.proposal.targets.some((target) => target.id === invoice.id),
      );
      return match?.reasons.map((reason) => reason.code) ?? [];
    };

    expect(await reasonsFor(500)).toContain('amount_within_tolerance');
    expect(await reasonsFor(100)).not.toContain('amount_within_tolerance');
    expect(await reasonsFor(0)).not.toContain('amount_within_tolerance');
  });
});
