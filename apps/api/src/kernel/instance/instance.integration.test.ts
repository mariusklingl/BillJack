// Acceptance of the sign-in – instance administration: only for instance admins (others: 404),
// no view into business data (its services never open a workspace unit of work), locking ends
// sessions, the last instance admin cannot lock themselves out.
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  browser,
  createTestAccount,
  enrol,
  sessionsOf,
  signInWithCode,
  type Browser,
  type TestAccount,
} from '../auth/test-support.ts';
import type * as UnitOfWork from '../ctx/unit-of-work.ts';
import { startTestbed, type Testbed } from '../testing/testbed.ts';

// Counts every workspace unit of work that is opened while the instance routes run.
const workspaceUnits = vi.hoisted(() => ({ count: 0 }));
vi.mock('../ctx/unit-of-work.ts', async (importOriginal) => {
  const original = await importOriginal<typeof UnitOfWork>();
  return {
    ...original,
    runInWorkspace: (...args: Parameters<typeof original.runInWorkspace>) => {
      workspaceUnits.count += 1;
      return original.runInWorkspace(...args);
    },
  };
});

let bed: Testbed;
let admin: TestAccount;
let adminClient: Browser;
let tom: TestAccount;
let tomSecret: Buffer;

beforeAll(async () => {
  bed = await startTestbed({ sessions: 'auth' });
  admin = await createTestAccount(bed, {
    name: 'Instanz Verwaltung',
    email: 'verwaltung@billjack.example',
    isInstanceAdmin: true,
  });
  adminClient = browser(bed);
  await enrol(adminClient, admin);
  tom = await createTestAccount(bed, {
    name: 'Tom Berger',
    email: 'tom@nordlicht-webstudio.example',
    memberships: [{ workspaceId: bed.workspaces.a.id, role: 'member' }],
  });
  tomSecret = await enrol(browser(bed), tom);
}, 180_000);

afterAll(async () => {
  await bed?.close();
});

beforeEach(() => {
  workspaceUnits.count = 0;
});

describe('instance administration', () => {
  it('does not exist for anybody but instance admins', async () => {
    const client = browser(bed);
    await signInWithCode(client, tom, tomSecret);
    expect((await client.request('/api/v1/instance')).status).toBe(404);
    const create = await client.request('/api/v1/instance/workspaces', {
      method: 'POST',
      body: { name: 'Fremd', ownerEmail: 'fremd@billjack.example' },
    });
    expect(create.status).toBe(404);
  });

  it('shows workspaces and users without opening any workspace', async () => {
    const response = await adminClient.request('/api/v1/instance');
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      version: string;
      workspaces: { name: string; memberCount: number }[];
      users: { email: string }[];
    };
    expect(body.workspaces.map((w) => w.name)).toContain('Nordlicht Webstudio');
    expect(body.users.map((u) => u.email)).toContain(tom.email);
    // Nothing but identity data: no business keys in the answer.
    expect(Object.keys(body).sort()).toEqual(['users', 'version', 'workspaces']);
    expect(workspaceUnits.count).toBe(0);
  });

  it('creates a workspace and invites its first owner – without a workspace unit of work', async () => {
    const response = await adminClient.request('/api/v1/instance/workspaces', {
      method: 'POST',
      body: { name: 'Petersen Ferienwohnung Nord', ownerEmail: 'hauke@petersen.example' },
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      workspace: { id: string };
      invitation: { role: string; email: string };
      acceptUrl: string;
    };
    expect(body.invitation).toMatchObject({ role: 'owner', email: 'hauke@petersen.example' });
    expect(workspaceUnits.count).toBe(0);
    await bed.settle();
    expect(bed.mailer.sent.some((mail) => mail.to === 'hauke@petersen.example')).toBe(true);

    // The invited owner accepts and owns the new workspace.
    const token = body.acceptUrl.split('#')[1] ?? '';
    const accept = await browser(bed).request(`/api/v1/invitations/${token}/accept`, {
      method: 'POST',
      body: { name: 'Hauke Petersen', password: 'erfundenes Passwort Hauke 1' },
    });
    expect(accept.status).toBe(201);
    const [member] = await bed.runtime.db
      .select()
      .from(schema.workspaceMembers)
      .where(eq(schema.workspaceMembers.workspaceId, body.workspace.id));
    expect(member?.role).toBe('owner');
  });

  it('locks a user: every session ends at once, sign-in fails; unlocking restores it', async () => {
    const tomClient = browser(bed);
    await signInWithCode(tomClient, tom, tomSecret);
    expect((await tomClient.request('/api/v1/session')).status).toBe(200);
    const lock = await adminClient.request(`/api/v1/instance/users/${tom.userId}/disable`, {
      method: 'POST',
      body: { disabled: true },
    });
    expect(lock.status).toBe(204);
    expect(workspaceUnits.count).toBe(0);
    expect(await sessionsOf(bed, tom.userId)).toHaveLength(0);
    expect((await tomClient.request('/api/v1/session')).status).toBe(401);
    const again = await browser(bed).request('/api/v1/auth/sign-in', {
      method: 'POST',
      body: { email: tom.email, password: tom.password },
    });
    expect(again.status).toBe(401);

    const unlock = await adminClient.request(`/api/v1/instance/users/${tom.userId}/disable`, {
      method: 'POST',
      body: { disabled: false },
    });
    expect(unlock.status).toBe(204);
    await signInWithCode(browser(bed), tom, tomSecret);
  });

  it('locks a workspace: its routes close for members', async () => {
    const tomClient = browser(bed);
    await signInWithCode(tomClient, tom, tomSecret);
    expect((await tomClient.request('/api/v1/probe/sequences')).status).toBe(200);
    workspaceUnits.count = 0;
    const lock = await adminClient.request(
      `/api/v1/instance/workspaces/${bed.workspaces.a.id}/disable`,
      { method: 'POST', body: { disabled: true } },
    );
    expect(lock.status).toBe(204);
    expect(workspaceUnits.count).toBe(0);
    expect((await tomClient.request('/api/v1/probe/sequences')).status).toBe(403);
    workspaceUnits.count = 0;
    const unlock = await adminClient.request(
      `/api/v1/instance/workspaces/${bed.workspaces.a.id}/disable`,
      { method: 'POST', body: { disabled: false } },
    );
    expect(unlock.status).toBe(204);
    expect(workspaceUnits.count).toBe(0);
  });

  it('never locks out the last instance admin', async () => {
    // The testbed's own admin account goes first, then the last one may not lock itself.
    const other = await adminClient.request(
      `/api/v1/instance/users/${bed.users.admin.id}/disable`,
      { method: 'POST', body: { disabled: true } },
    );
    expect(other.status).toBe(204);
    const self = await adminClient.request(`/api/v1/instance/users/${admin.userId}/disable`, {
      method: 'POST',
      body: { disabled: true },
    });
    expect(self.status).toBe(409);
    expect((await adminClient.request('/api/v1/instance')).status).toBe(200);
  });

  it('records every instance action as a security event', async () => {
    const kinds = (await bed.runtime.db.select().from(schema.securityEvents)).map((e) => e.kind);
    expect(kinds).toEqual(
      expect.arrayContaining([
        'instance.workspace_created',
        'instance.user_disabled',
        'instance.user_enabled',
        'instance.workspace_disabled',
        'instance.workspace_enabled',
      ]),
    );
  });
});
