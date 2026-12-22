// Test harness of the AI module: the kernel's testbed (real PostgreSQL, real job queue) with the
// AI module mounted. Receipts are read and saved through receipts/public.ts; an uploaded draft is
// written straight into its table with a stored file (the receipts module offers no public
// upload, and its own tests cover uploading). The provider is the fake of `kernel/ai/testing.ts`:
// no test reaches a real service and there is no real key. Used by `*.integration.test.ts` only.
// Everything in here is invented.
import type {
  AiSettings,
  Receipt,
  ReceiptDraftContent,
  SaveAiSettingsRequest,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { expect } from 'vitest';
import { createFakeAi, type FakeAi } from '../../kernel/ai/testing.ts';
import { composeApp } from '../../kernel/app-factory.ts';
import { files, type AiPolicy, type Ctx } from '../../kernel/index.ts';
import { startJobWorkers } from '../../kernel/jobs/runner.ts';
import {
  PUBLIC_ORIGIN,
  PUBLIC_URL,
  startTestbed,
  TEST_JOB_SETTINGS,
  type Testbed,
  type TestWorkspace,
} from '../../kernel/testing/testbed.ts';
import { TEST_SESSION_HEADER } from '../../kernel/testing/test-sessions.ts';
import { listCategories } from '../categories/public.ts';
import { getReceipt, updateReceiptDraft } from '../receipts/public.ts';
import type { AiDeps } from './deps.ts';
import { createAiModule } from './module.ts';

/** An invented provider key; no output of any test may ever contain it. */
export const API_KEY = 'sk-test-Erfunden-Schluessel-2027-QX7w';

export interface CallOptions {
  readonly session?: string | null;
  readonly body?: unknown;
  readonly form?: FormData;
}

export interface AiBed {
  readonly bed: Testbed;
  readonly fake: FakeAi;
  /** The address policy of the module, switchable per test. */
  readonly policy: { allowPrivateHosts: boolean };
  readonly sessions: {
    readonly owner: string;
    readonly member: string;
    readonly readonly: string;
    readonly ownerB: string;
  };
  /** `path` below `/api/v1`, e.g. `/ai/settings`. */
  call(method: string, path: string, options?: CallOptions): Promise<Response>;
  close(): Promise<void>;
}

/** Host names the tests resolve without DNS. */
const TEST_HOSTS: Record<string, string[]> = {
  'gateway.billjack.example': ['203.0.114.30'],
  'intern.billjack.example': ['10.0.0.7'],
};

export async function startAiBed(): Promise<AiBed> {
  const bed = await startTestbed();
  const fake = createFakeAi();
  const policy: AiPolicy & { allowPrivateHosts: boolean } = { allowPrivateHosts: false };
  const deps: AiDeps = {
    policy,
    providerFor: fake.factory,
    lookup: (host) => {
      const fixed = TEST_HOSTS[host];
      return fixed ? Promise.resolve(fixed) : Promise.reject(new Error('unknown test host'));
    },
  };
  const aiModule = createAiModule(deps);
  await startJobWorkers(
    bed.runtime,
    bed.queue,
    aiModule.jobs ?? [],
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
    [aiModule],
  );
  return {
    bed,
    fake,
    policy,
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
      let body: string | FormData | undefined;
      if (options.form) body = options.form;
      else if (options.body !== undefined && method !== 'GET') {
        body = JSON.stringify(options.body);
        headers['Content-Type'] = 'application/json';
      }
      return Promise.resolve(
        app.request(`/api/v1${path}`, {
          method,
          headers,
          ...(body === undefined ? {} : { body }),
        }),
      );
    },
    close: () => bed.close(),
  };
}

// ── settings ─────────────────────────────────────────────────────────────────────────────────

export const settingsRequest = (
  overrides: Partial<SaveAiSettingsRequest> = {},
): SaveAiSettingsRequest => ({
  model: 'claude-opus-5-5',
  baseUrl: null,
  enabledCapabilities: [],
  monthlyCallLimit: 200,
  acceptDataTransfer: false,
  ...overrides,
});

export async function readJson<T>(response: Response, status = 200): Promise<T> {
  const text = await response.text();
  expect(response.status, text).toBe(status);
  return JSON.parse(text) as T;
}

/** Key, switches and agreement as an owner sets them up; returns the settings. */
export async function setUp(
  t: AiBed,
  overrides: Partial<SaveAiSettingsRequest> = {},
  session = t.sessions.owner,
): Promise<AiSettings> {
  await readJson(await t.call('PUT', '/ai/settings/key', { session, body: { apiKey: API_KEY } }));
  return readJson<AiSettings>(
    await t.call('PUT', '/ai/settings', {
      session,
      body: settingsRequest({
        enabledCapabilities: ['receipt_extraction', 'text_draft'],
        acceptDataTransfer: true,
        ...overrides,
      }),
    }),
  );
}

// ── receipts ─────────────────────────────────────────────────────────────────────────────────

const encoder = new TextEncoder();

/** A small PDF; `label` makes its bytes unique. */
export const pdf = (label: string): Uint8Array =>
  encoder.encode(`%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n% ${label}\ntrailer\n%%EOF\n`);

/**
 * A draft as an upload leaves it: the file stored by the kernel, the receipt row pointing to it
 * (`source: "upload"`). Without `label`, a draft typed by hand without a file.
 */
export async function upload(
  t: AiBed,
  label: string | null,
  workspace: TestWorkspace = t.bed.workspaces.a,
): Promise<Receipt> {
  return t.bed.inWorkspace(workspace, async (ctx) => {
    const file =
      label === null
        ? null
        : await files.store(ctx, {
            bytes: pdf(label),
            originalName: 'beleg.pdf',
            allowedMimeTypes: ['application/pdf'],
          });
    const [row] = await ctx.db
      .insert(schema.receipts)
      .values({
        workspaceId: ctx.workspaceId,
        source: file ? 'upload' : 'manual',
        direction: 'expense',
        fileId: file?.id ?? null,
        fileSha256: file?.sha256 ?? null,
        createdBy:
          workspace.id === t.bed.workspaces.b.id ? t.bed.users.ownerB.id : t.bed.users.owner.id,
      })
      .returning({ id: schema.receipts.id });
    const receipt = row ? await getReceipt(ctx, row.id) : null;
    if (!receipt) throw new Error('fixture: receipt not created');
    return receipt;
  });
}

export async function readReceipt(t: AiBed, id: string): Promise<Receipt> {
  const receipt = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => getReceipt(ctx, id));
  if (!receipt) throw new Error('fixture: receipt vanished');
  return receipt;
}

/** Saves a draft the way the editor does (receipts/public.ts). */
export function saveDraft(
  t: AiBed,
  id: string,
  revision: number,
  content: ReceiptDraftContent,
): Promise<Receipt> {
  return t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
    updateReceiptDraft(ctx, id, revision, content),
  );
}

/** The ID of a start category by its stable key. */
export async function categoryId(t: AiBed, workspace: TestWorkspace, key: string): Promise<string> {
  const categories = await t.bed.inWorkspace(workspace, (ctx) => listCategories(ctx));
  const found = categories.find((category) => category.key === key);
  if (!found) throw new Error(`No start category ${key}`);
  return found.id;
}

/** A contact written straight into its table (invented). */
export async function createContact(
  t: AiBed,
  workspace: TestWorkspace,
  displayName: string,
): Promise<string> {
  return t.bed.inWorkspace(workspace, async (ctx: Ctx) => {
    const [row] = await ctx.db
      .insert(schema.contacts)
      .values({
        workspaceId: ctx.workspaceId,
        kind: 'organization',
        roles: ['supplier'],
        organizationName: displayName,
        isBusiness: true,
        displayName,
        // What the contacts module stores for its search (lower case).
        searchText: displayName.toLowerCase(),
      })
      .returning({ id: schema.contacts.id });
    if (!row) throw new Error('fixture: contact not created');
    return row.id;
  });
}

// ── checks ───────────────────────────────────────────────────────────────────────────────────

export const errorOf = async (
  response: Response,
): Promise<{ code: string; details?: Record<string, unknown> }> =>
  ((await response.json()) as { error: { code: string; details?: Record<string, unknown> } }).error;

/** Calls recorded for workspace A. */
export async function callsOf(t: AiBed, workspace: TestWorkspace = t.bed.workspaces.a) {
  return t.bed.inWorkspace(workspace, (ctx) => ctx.db.select().from(schema.aiCalls));
}

/** Everything stored about the AI and every event and audit entry, as one text. */
export async function everythingStored(t: AiBed): Promise<string> {
  const parts: string[] = [];
  for (const workspace of [t.bed.workspaces.a, t.bed.workspaces.b]) {
    await t.bed.inWorkspace(workspace, async (ctx) => {
      parts.push(JSON.stringify(await ctx.db.select().from(schema.aiSettings)));
      parts.push(JSON.stringify(await ctx.db.select().from(schema.aiCalls)));
      parts.push(JSON.stringify(await ctx.db.select().from(schema.aiSuggestions)));
      parts.push(JSON.stringify(await ctx.db.select().from(schema.outboxEvents)));
      parts.push(JSON.stringify(await ctx.db.select().from(schema.auditLog)));
    });
  }
  return parts.join('\n');
}

/** A clean receipt answer of the model (snake case, as the extractor asks for it). */
export const receiptAnswer = (overrides: Record<string, unknown> = {}) => ({
  counterparty_name: 'Papierhaus Nord GmbH',
  receipt_number: 'R-2027-118',
  receipt_date: '2027-03-04',
  due_date: null,
  service_date: null,
  currency: 'EUR',
  total_cents: 5_950,
  category_id: null,
  items: [],
  confidence: {
    counterparty_name: 'high',
    receipt_number: 'high',
    receipt_date: 'high',
    total_cents: 'high',
    items: 'medium',
    category_id: 'low',
  },
  reason: 'Rechnung eines Bürobedarfshändlers.',
  ...overrides,
});
