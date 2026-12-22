// Test harness for the public API with tokens and the MCP endpoint: the kernel's testbed (real
// PostgreSQL) with every module mounted, as `createApp` composes it, and an MCP client of the SDK
// that talks to the app in the same process. Used by `*.integration.test.ts` only.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApiTokenResponseSchema, type TokenScope } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { composeApp } from '../kernel/app-factory.ts';
import {
  PUBLIC_ORIGIN,
  PUBLIC_URL,
  startTestbed,
  type Testbed,
  type TestUser,
  type TestWorkspace,
} from '../kernel/testing/testbed.ts';
import { TEST_SESSION_HEADER } from '../kernel/testing/test-sessions.ts';
import { modules } from '../modules/index.ts';

export interface CallOptions {
  readonly session?: string;
  readonly token?: string;
  readonly body?: unknown;
  readonly headers?: Record<string, string>;
}

export function composeFullApp(bed: Testbed) {
  return composeApp(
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
        token: { limit: 100_000, windowSeconds: 60 },
      },
    },
    modules,
  );
}

export interface FullBed {
  readonly bed: Testbed;
  readonly app: ReturnType<typeof composeFullApp>;
  /** `path` below `/api/v1`. */
  call(method: string, path: string, options?: CallOptions): Promise<Response>;
  /** Creates a token for `user` in its workspace and returns the token itself. */
  token(user: TestUser, scopes: readonly TokenScope[], workspace?: TestWorkspace): Promise<string>;
  /** An MCP client connected with `token`. */
  mcp(token: string): Promise<Client>;
  close(): Promise<void>;
}

export async function startFullBed(): Promise<FullBed> {
  const bed = await startTestbed();
  const app = composeFullApp(bed);
  const clients: Client[] = [];
  const call: FullBed['call'] = (method, path, options = {}) => {
    const headers: Record<string, string> = { ...options.headers };
    if (options.session) headers[TEST_SESSION_HEADER] = options.session;
    if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
    if (method !== 'GET' && !options.token) headers['Origin'] = PUBLIC_ORIGIN;
    let body: string | undefined;
    if (options.body !== undefined && method !== 'GET') {
      body = JSON.stringify(options.body);
      headers['Content-Type'] = 'application/json';
    }
    return Promise.resolve(
      app.request(`/api/v1${path}`, { method, headers, ...(body === undefined ? {} : { body }) }),
    );
  };
  return {
    bed,
    app,
    call,
    token: async (user, scopes, workspace = bed.workspaces.a) => {
      const session = bed.signIn(user, { activeWorkspaceId: workspace.id });
      const response = await call('POST', '/api-access/tokens', {
        session,
        body: { name: `Test ${scopes.join('+')}`, scopes },
      });
      if (response.status !== 201) throw new Error(`token: ${String(response.status)}`);
      return createApiTokenResponseSchema.parse(await response.json()).secret;
    },
    mcp: async (token) => {
      const transport = new StreamableHTTPClientTransport(new URL('/api/v1/mcp', PUBLIC_URL), {
        fetch: (url, init) => Promise.resolve(app.request(String(url), init)),
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      });
      const client = new Client({ name: 'billjack-test', version: '1.0.0' });
      await client.connect(transport);
      clients.push(client);
      return client;
    },
    close: async () => {
      for (const client of clients) await client.close();
      await bed.close();
    },
  };
}

/** Company profile and small-business status, written straight into the settings tables. */
export async function setUpCompany(t: FullBed, workspace: TestWorkspace): Promise<void> {
  await t.bed.inWorkspace(workspace, async (ctx) => {
    await ctx.db.insert(schema.companyProfile).values({
      workspaceId: ctx.workspaceId,
      name: 'Nordlicht Webstudio',
      owner: 'Jana Petersen',
      street: 'Musterweg 12',
      zip: '24103',
      city: 'Kiel',
      country: 'DE',
      email: 'hallo@billjack.example',
      taxNumber: '12/345/67890',
      defaultPaymentTermDays: 14,
    });
    await ctx.db.insert(schema.taxStatusPeriods).values({
      id: uuidv7(),
      workspaceId: ctx.workspaceId,
      validFrom: '2027-01-01',
      regime: 'small_business',
      isFoundingYear: false,
      incomeType: 'freelance',
      reason: 'Einrichtung',
    });
  });
}
