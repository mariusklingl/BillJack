// Test harness of the inbox module: the kernel's testbed (real PostgreSQL, real job queue) with
// the inbox mounted, the in-memory IMAP stand-in instead of a server, and the mailbox of
// `delivery` written straight into its table (sealed password). Receipts are reached through
// their public.ts; finalizing one is written as the receipts module would write it. The inbox's
// own event handlers are run with `deliver()`. Used by `*.integration.test.ts` only.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { receiptEvents } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { and, asc, eq } from 'drizzle-orm';
import { createHandlerIndex } from '../../kernel/bootstrap.ts';
import { composeApp } from '../../kernel/app-factory.ts';
import { runAsSystem } from '../../kernel/ctx/unit-of-work.ts';
import { deliverEvent } from '../../kernel/events/dispatcher.ts';
import { createMailInbox, secrets, type Ctx, type WorkspaceSteps } from '../../kernel/index.ts';
import { startJobWorkers } from '../../kernel/jobs/runner.ts';
import { createMemoryImap, type MemoryImap } from '../../kernel/mail/inbound/testing.ts';
import {
  PUBLIC_ORIGIN,
  PUBLIC_URL,
  startTestbed,
  TEST_JOB_SETTINGS,
  type Testbed,
  type TestWorkspace,
} from '../../kernel/testing/testbed.ts';
import { TEST_SESSION_HEADER } from '../../kernel/testing/test-sessions.ts';
import type { InboxDeps } from './deps.ts';
import { runFetch } from './fetch.ts';
import type { FetchJobData } from './job-ref.ts';
import { createInboxModule } from './module.ts';

/** The purposes `delivery` seals its passwords with (`delivery/account.ts`). */
const SMTP_PURPOSE = 'mail_account.smtp';
const IMAP_PURPOSE = 'mail_account.imap';

/** An invented password; no test output may ever contain it. */
export const INBOX_IMAP_PASSWORD = 'Erfunden-Posteingang-Geheimnis-2027';

export interface CallOptions {
  readonly session?: string | null;
  readonly body?: unknown;
}

export interface InboxBed {
  readonly bed: Testbed;
  readonly imap: MemoryImap;
  readonly sessions: {
    readonly owner: string;
    readonly member: string;
    readonly readonly: string;
    readonly ownerB: string;
  };
  /** `path` below `/api/v1`, e.g. `/inbox/settings`. */
  call(method: string, path: string, options?: CallOptions): Promise<Response>;
  /** One run of the job `inbox.fetch` for a workspace, as the worker would run it. */
  fetch(workspace?: TestWorkspace, data?: FetchJobData): Promise<void>;
  /** Runs the inbox's handlers for every event raised and not yet handled. */
  deliver(): Promise<number>;
  inA<T>(fn: (ctx: Ctx) => Promise<T>, workspace?: TestWorkspace): Promise<T>;
  close(): Promise<void>;
}

const HANDLER_PREFIX = 'inbox.';

export async function startInboxBed(): Promise<InboxBed> {
  const bed = await startTestbed();
  const imap = createMemoryImap();
  const deps: InboxDeps = {
    inbox: createMailInbox({
      policy: { allowPrivateHosts: true, allowedPorts: [993] },
      reader: imap,
      lookup: (host) =>
        host === 'imap.billjack.example'
          ? Promise.resolve(['203.0.114.11'])
          : Promise.reject(new Error('unknown test host')),
    }),
  };
  const inboxModule = createInboxModule(deps);
  // Only the inbox module: receipts are reached through their public.ts (module boundary).
  const modules = [inboxModule] as const;
  await startJobWorkers(
    bed.runtime,
    bed.queue,
    inboxModule.jobs ?? [],
    bed.handlers,
    TEST_JOB_SETTINGS,
  );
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
    modules,
  );
  const handlers = createHandlerIndex(modules);
  const stepsFor = (workspace: TestWorkspace): WorkspaceSteps => ({
    workspaceId: workspace.id,
    requestId: `test:${uuidv7()}`,
    clock: { now: () => bed.clock.now(), today: () => bed.clock.now().toISOString().slice(0, 10) },
    step: (fn) => bed.inWorkspace(workspace, fn),
  });
  return {
    bed,
    imap,
    sessions: {
      owner: bed.signIn(bed.users.owner, { activeWorkspaceId: bed.workspaces.a.id }),
      member: bed.signIn(bed.users.member, { activeWorkspaceId: bed.workspaces.a.id }),
      readonly: bed.signIn(bed.users.readonly, { activeWorkspaceId: bed.workspaces.a.id }),
      ownerB: bed.signIn(bed.users.ownerB, { activeWorkspaceId: bed.workspaces.b.id }),
    },
    call: (method, path, options = {}) => {
      const headers: Record<string, string> = {};
      if (options.session) headers[TEST_SESSION_HEADER] = options.session;
      if (method !== 'GET') headers['Origin'] = PUBLIC_ORIGIN;
      let body: string | undefined;
      if (options.body !== undefined && method !== 'GET') {
        body = JSON.stringify(options.body);
        headers['Content-Type'] = 'application/json';
      }
      return Promise.resolve(
        app.request(`/api/v1${path}`, { method, headers, ...(body === undefined ? {} : { body }) }),
      );
    },
    fetch: (workspace = bed.workspaces.a, data = {}) => runFetch(stepsFor(workspace), deps, data),
    deliver: async () => {
      let delivered = 0;
      // Handlers raise events themselves (drafts → receipt events): run until nothing is left.
      for (let round = 0; round < 10; round += 1) {
        const events = await runAsSystem(bed.runtime, 'test.deliver', (system) =>
          system.db
            .select()
            .from(schema.outboxEvents)
            .orderBy(asc(schema.outboxEvents.occurredAt), asc(schema.outboxEvents.id)),
        );
        let round_delivered = 0;
        for (const event of events) {
          for (const handler of handlers.forEvent(event.type, event.version)) {
            if (!handler.name.startsWith(HANDLER_PREFIX)) continue;
            const result = await deliverEvent(bed.runtime, handlers, {
              eventId: event.id,
              workspaceId: event.workspaceId,
              handler: handler.name,
            });
            if (result === 'delivered') round_delivered += 1;
          }
        }
        delivered += round_delivered;
        if (round_delivered === 0) break;
      }
      return delivered;
    },
    inA: (fn, workspace = bed.workspaces.a) => bed.inWorkspace(workspace, fn),
    close: () => bed.close(),
  };
}

// ── invented data ────────────────────────────────────────────────────────────────────────────

/** The mailbox of `delivery` with IMAP access to the stand-in (sealed passwords, as delivery does). */
export async function setUpMailAccount(
  t: InboxBed,
  workspace: TestWorkspace,
  options: { imap?: boolean; username?: string } = {},
): Promise<string> {
  const id = uuidv7();
  await t.bed.inWorkspace(workspace, async (ctx) => {
    const smtp = await secrets.seal(ctx, SMTP_PURPOSE, 'Erfunden-Smtp-Geheimnis-2027');
    const imap = await secrets.seal(ctx, IMAP_PURPOSE, INBOX_IMAP_PASSWORD);
    const withImap = options.imap ?? true;
    await ctx.db.insert(schema.mailAccounts).values({
      id,
      workspaceId: ctx.workspaceId,
      fromName: 'Nordlicht Webstudio',
      fromEmail: 'hallo@billjack.example',
      smtpHost: 'smtp.billjack.example',
      smtpPort: 587,
      smtpSecurity: 'starttls',
      smtpUsername: 'hallo@billjack.example',
      smtpSecretEnc: smtp.ciphertext,
      smtpKeyVersion: smtp.keyVersion,
      ...(withImap
        ? {
            imapHost: 'imap.billjack.example',
            imapPort: 993,
            imapSecurity: 'tls' as const,
            imapUsername: options.username ?? 'hallo@billjack.example',
            imapSecretEnc: imap.ciphertext,
            imapKeyVersion: imap.keyVersion,
            sentFolder: 'Gesendet',
          }
        : {}),
    });
  });
  return id;
}

/** Changes the IMAP user name of the mailbox straight in its table – another mailbox. */
export async function changeImapUser(
  t: InboxBed,
  workspace: TestWorkspace,
  accountId: string,
  username: string,
): Promise<void> {
  await t.bed.inWorkspace(workspace, (ctx) =>
    ctx.db
      .update(schema.mailAccounts)
      .set({ imapUsername: username })
      .where(
        and(
          eq(schema.mailAccounts.workspaceId, ctx.workspaceId),
          eq(schema.mailAccounts.id, accountId),
        ),
      ),
  );
}

const fixture = (name: string): Uint8Array =>
  readFileSync(
    fileURLToPath(
      new URL(
        `../../../../../packages/domain/src/e-invoice/read/fixtures/${name}`,
        import.meta.url,
      ),
    ),
  );

/** XRechnung (CII) of the domain tests: 150,91 € in two VAT groups (invented). */
export const CII_XML = (): Uint8Array => fixture('cii-xrechnung.xml');
/** UBL invoice of the domain tests: 285,60 €, service period January 2027 (invented). */
export const UBL_XML = (): Uint8Array => fixture('ubl-invoice.xml');

/** A hybrid PDF (ZUGFeRD / Factur-X) with the XML as an embedded file, uncompressed. */
export function zugferdPdf(xml: Uint8Array): Uint8Array {
  const head = new TextEncoder().encode(
    `%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n` +
      `2 0 obj\n<< /Type /EmbeddedFile /Subtype /text#2Fxml /Length ${String(xml.length)} >>\nstream\n`,
  );
  const tail = new TextEncoder().encode('\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
  const bytes = new Uint8Array(head.length + xml.length + tail.length);
  bytes.set(head, 0);
  bytes.set(xml, head.length);
  bytes.set(tail, head.length + xml.length);
  return bytes;
}

/**
 * Finalizes a draft as the receipts module would (status, sum, retention; one category per item)
 * and raises `receipt.finalized` – the module offers no public way to finalize.
 */
export async function finalizeReceipt(
  t: InboxBed,
  receiptId: string,
  categoryId: string,
): Promise<void> {
  await t.inA(async (ctx) => {
    const items = await ctx.db
      .select()
      .from(schema.receiptItems)
      .where(
        and(
          eq(schema.receiptItems.workspaceId, ctx.workspaceId),
          eq(schema.receiptItems.receiptId, receiptId),
        ),
      );
    await ctx.db
      .update(schema.receiptItems)
      .set({ categoryId })
      .where(
        and(
          eq(schema.receiptItems.workspaceId, ctx.workspaceId),
          eq(schema.receiptItems.receiptId, receiptId),
        ),
      );
    const gross = items.reduce((sum, line) => sum + (line.amountCents ?? 0), 0);
    const [receipt] = await ctx.db
      .update(schema.receipts)
      .set({
        status: 'open',
        finalizedAt: ctx.clock.now(),
        grossCents: gross,
        openCents: gross,
        retainUntil: '2037-12-31',
      })
      .where(
        and(eq(schema.receipts.workspaceId, ctx.workspaceId), eq(schema.receipts.id, receiptId)),
      )
      .returning();
    if (!receipt?.receiptDate) throw new Error('receipt not finalizable');
    await ctx.emit(
      receiptEvents.ReceiptFinalized,
      {
        receiptId,
        direction: receipt.direction,
        contactId: receipt.contactId,
        receiptDate: receipt.receiptDate,
        dueDate: receipt.dueDate,
        grossCents: gross,
        paymentMethod: receipt.paymentMethod,
        paidOn: receipt.paidOn,
        sourceTransactionId: null,
        reverseCharge: receipt.reverseCharge,
        fileId: receipt.fileId,
      },
      { entity: { type: 'receipt', id: receiptId }, summary: 'Ausgabebeleg festgeschrieben' },
    );
  });
}
