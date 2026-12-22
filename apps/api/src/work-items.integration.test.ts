// The worklist with the real modules (PLT-05): every module announces its
// sources in its manifest, the dashboard collects them, and against a real database none of them
// fails. The sources themselves are tested in their own modules.
import { dashboardSchema, workItemsResponseSchema } from '@billjack/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { workItemSources } from './kernel/index.ts';
import { startFullBed, type FullBed } from './mcp/testing.ts';
import { modules } from './modules/index.ts';

let t: FullBed;

beforeAll(async () => {
  t = await startFullBed();
}, 180_000);

afterAll(async () => {
  await t?.close();
});

describe('registered sources', () => {
  it('PLT-05: every module announced its entries with one line in its manifest', () => {
    expect(
      workItemSources(modules)
        .map((source) => source.key)
        .sort(),
    ).toEqual([
      'allocation.ignored_income',
      'allocation.receipts',
      'allocation.transactions',
      'bank.coverage',
      'delivery.failed',
      'digest.failed',
      'dunning.due',
      'inbox.review',
      'invoices.drafts',
      'invoices.overdue',
      'invoices.turnover_limit',
      'offers.expiring',
      'recurring.attention',
      'reports.year_end',
      'tax-reserve.prepayments',
    ]);
  });

  it('PLT-05: every source has a German label, which a failed source shows', () => {
    for (const source of workItemSources(modules)) {
      expect(source.label, source.key).not.toBe(source.key);
      expect(source.permission).toBe('read');
    }
  });
});

describe('GET /dashboard/work-items with the real sources', () => {
  it('runs every source against the database without one failing', async () => {
    const session = t.bed.signIn(t.bed.users.owner, { activeWorkspaceId: t.bed.workspaces.a.id });
    const response = await t.call('GET', '/dashboard/work-items', { session });
    expect(response.status).toBe(200);
    const { items } = workItemsResponseSchema.parse(await response.json());
    expect(items.filter((item) => item.kind === 'source_failed')).toEqual([]);
  });

  it('is open to a token with the scope read – the overview and the worklist', async () => {
    const token = await t.token(t.bed.users.owner, ['read']);
    const items = await t.call('GET', '/dashboard/work-items', { token });
    expect(items.status).toBe(200);
    const board = await t.call('GET', '/dashboard', { token });
    expect(board.status).toBe(200);
    expect(dashboardSchema.parse(await board.json()).year).toBe(2027);
  });

  it('refuses a request without a session or token', async () => {
    expect((await t.call('GET', '/dashboard/work-items')).status).toBe(401);
    expect((await t.call('GET', '/dashboard')).status).toBe(401);
  });
});
