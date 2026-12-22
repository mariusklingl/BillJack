// Test harness of the settings module: the kernel's testbed (real PostgreSQL) with this module
// mounted, and a small request helper. Used by `*.integration.test.ts` only.
import { composeApp } from '../../kernel/app-factory.ts';
import {
  PUBLIC_ORIGIN,
  PUBLIC_URL,
  startTestbed,
  type Testbed,
  type TestUser,
} from '../../kernel/testing/testbed.ts';
import { TEST_SESSION_HEADER } from '../../kernel/testing/test-sessions.ts';
import { settingsModule } from './module.ts';

export interface SettingsBed {
  readonly bed: Testbed;
  readonly sessions: {
    readonly owner: string;
    readonly member: string;
    readonly readonly: string;
    readonly ownerB: string;
  };
  call(
    method: string,
    path: string,
    options?: { session?: string | null; body?: unknown; form?: FormData },
  ): Promise<Response>;
}

export async function startSettingsBed(): Promise<SettingsBed> {
  const bed = await startTestbed();
  const app = composeApp(
    {
      runtime: bed.runtime,
      identity: bed.identity,
      sessions: bed.sessions,
      publicUrl: PUBLIC_URL,
      production: false,
      clientIp: () => '192.0.2.10',
    },
    [settingsModule],
  );
  const sessionFor = (user: TestUser, workspaceId = bed.workspaces.a.id): string =>
    bed.signIn(user, { activeWorkspaceId: workspaceId });
  return {
    bed,
    sessions: {
      owner: sessionFor(bed.users.owner),
      member: sessionFor(bed.users.member),
      readonly: sessionFor(bed.users.readonly),
      ownerB: sessionFor(bed.users.ownerB, bed.workspaces.b.id),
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
        app.request(`/api/v1/settings${path}`, {
          method,
          headers,
          ...(body === undefined ? {} : { body }),
        }),
      );
    },
  };
}
