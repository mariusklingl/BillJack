// Test harness of the tax-reserve module: the kernel's testbed (real PostgreSQL, clock at
// 2027-03-05) with the module mounted. Bank lines and their allocations are written the way the
// reports and dashboard tests write them – straight into the tables, the guards of the database
// still check every row. Used by `*.integration.test.ts` only. Everything is invented.
import type { Transaction } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { and, asc, eq } from 'drizzle-orm';
import { composeApp } from '../../kernel/app-factory.ts';
import type { Ctx } from '../../kernel/index.ts';
import {
  PUBLIC_ORIGIN,
  PUBLIC_URL,
  startTestbed,
  type Testbed,
  type TestWorkspace,
} from '../../kernel/testing/testbed.ts';
import { TEST_SESSION_HEADER } from '../../kernel/testing/test-sessions.ts';
import * as banking from '../banking/public.ts';
import { listCategories } from '../categories/public.ts';
import { taxReserveModule } from './module.ts';

export interface CallOptions {
  readonly method?: 'GET' | 'PUT' | 'POST';
  readonly session?: string | null;
  readonly body?: unknown;
}

export interface ReserveBed {
  readonly bed: Testbed;
  readonly sessions: {
    readonly owner: string;
    readonly member: string;
    readonly readonly: string;
    readonly ownerB: string;
  };
  /** `path` below `/api/v1/tax-reserve`. */
  call(path: string, options?: CallOptions): Promise<Response>;
  /** A unit of work of workspace A (or the given one). */
  inA<T>(fn: (ctx: Ctx) => Promise<T>, workspace?: TestWorkspace): Promise<T>;
}

export async function startReserveBed(): Promise<ReserveBed> {
  const bed = await startTestbed();
  const app = composeApp(
    {
      runtime: bed.runtime,
      identity: bed.identity,
      sessions: bed.sessions,
      publicUrl: PUBLIC_URL,
      production: false,
      clientIp: () => '192.0.2.10',
      rateLimits: {
        ip: { limit: 100_000, windowSeconds: 60 },
        session: { limit: 100_000, windowSeconds: 60 },
      },
    },
    [taxReserveModule],
  );
  return {
    bed,
    sessions: {
      owner: bed.signIn(bed.users.owner, { activeWorkspaceId: bed.workspaces.a.id }),
      member: bed.signIn(bed.users.member, { activeWorkspaceId: bed.workspaces.a.id }),
      readonly: bed.signIn(bed.users.readonly, { activeWorkspaceId: bed.workspaces.a.id }),
      ownerB: bed.signIn(bed.users.ownerB, { activeWorkspaceId: bed.workspaces.b.id }),
    },
    call: (path, options = {}) => {
      const method = options.method ?? 'GET';
      const headers: Record<string, string> = {};
      if (options.session) headers[TEST_SESSION_HEADER] = options.session;
      if (method !== 'GET') headers['Origin'] = PUBLIC_ORIGIN;
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      return Promise.resolve(
        app.request(`/api/v1/tax-reserve${path}`, {
          method,
          headers,
          ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
        }),
      );
    },
    inA: (fn, workspace = bed.workspaces.a) => bed.inWorkspace(workspace, fn),
  };
}

export const OWN_IBAN = 'DE89370400440532013000';

/** The bank account of the workspace (created on first use). */
export async function bankAccountId(t: ReserveBed, workspace: TestWorkspace): Promise<string> {
  return t.inA(async (ctx) => {
    const [found] = await ctx.db
      .select({ id: schema.paymentAccounts.id })
      .from(schema.paymentAccounts)
      .where(
        and(
          eq(schema.paymentAccounts.workspaceId, ctx.workspaceId),
          eq(schema.paymentAccounts.kind, 'bank'),
        ),
      )
      .orderBy(asc(schema.paymentAccounts.createdAt))
      .limit(1);
    if (found) return found.id;
    const id = uuidv7();
    await ctx.db.insert(schema.paymentAccounts).values({
      id,
      workspaceId: ctx.workspaceId,
      name: 'Geschäftskonto',
      kind: 'bank',
      iban: OWN_IBAN,
    });
    return id;
  }, workspace);
}

/** The ID of a start category by its stable key (seeds the start categories first). */
export async function categoryId(
  t: ReserveBed,
  key: string,
  workspace: TestWorkspace,
): Promise<string> {
  const categories = await t.inA((ctx) => listCategories(ctx), workspace);
  const found = categories.find((category) => category.key === key);
  if (!found) throw new Error(`No start category ${key}`);
  return found.id;
}

/** A bank line as an import would make it (signed amount, open in full). */
export async function createLine(
  t: ReserveBed,
  input: { amountCents: number; bookingDate: string },
  workspace: TestWorkspace,
): Promise<Transaction> {
  const account = await bankAccountId(t, workspace);
  const id = uuidv7();
  await t.inA(async (ctx) => {
    await ctx.db.insert(schema.transactions).values({
      id,
      workspaceId: ctx.workspaceId,
      accountId: account,
      importId: null,
      bookingDate: input.bookingDate,
      valueDate: null,
      counterpartyName:
        input.amountCents < 0 ? 'Finanzamt Musterstadt' : 'Tischlerei Holzwerk GmbH',
      counterpartyIban: null,
      type: 'transfer',
      reference: null,
      amountCents: input.amountCents,
      openCents: Math.abs(input.amountCents),
      state: 'open',
      searchText: '',
    });
  }, workspace);
  const line = await t.inA((ctx) => banking.getTransaction(ctx, id), workspace);
  if (!line) throw new Error('transaction not found');
  return line;
}

/**
 * A bank line booked in full on a category, as the allocation module books it directly
 * (R-ZUO-05): the allocation row, then the open amount of the line.
 */
export async function bookOnCategory(
  t: ReserveBed,
  input: { amountCents: number; bookingDate: string; categoryKey: string },
  workspace: TestWorkspace = t.bed.workspaces.a,
): Promise<string> {
  const category = await categoryId(t, input.categoryKey, workspace);
  const line = await createLine(t, input, workspace);
  const id = uuidv7();
  await t.inA(async (ctx) => {
    await ctx.db.insert(schema.allocations).values({
      id,
      workspaceId: ctx.workspaceId,
      transactionId: line.id,
      accountId: line.accountId,
      targetType: 'category',
      invoiceId: null,
      receiptId: null,
      categoryId: category,
      amountCents: line.amountCents,
      kind: 'direct',
      recognizedOn: line.bookingDate,
      recognizedReason: null,
      source: 'manual',
    });
    await banking.setAllocationState(ctx, line.id, 0);
  }, workspace);
  return id;
}

export async function readJson<T = unknown>(response: Response, status = 200): Promise<T> {
  const text = await response.text();
  if (response.status !== status) {
    throw new Error(`expected ${String(status)}, got ${String(response.status)}: ${text}`);
  }
  return JSON.parse(text) as T;
}
