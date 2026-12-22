// Acceptance of the sign-in – members, roles and invitations: only `manage` with fresh
// re-authentication administers members, the last owner always stays (also under parallel
// requests), invitations are single-use, expire, are bound to their address and fail without
// saying why.
import { schema } from '@billjack/db';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REAUTH_MAX_AGE_MS } from '../http/access.ts';
import { startTestbed, type Testbed } from '../testing/testbed.ts';
import { INVITATION_TTL_MS } from './invitation-token.ts';

let bed: Testbed;

beforeAll(async () => {
  bed = await startTestbed();
}, 180_000);

afterAll(async () => {
  await bed?.close();
});

const errorOf = async (response: Response) =>
  ((await response.json()) as { error: { code: string; message: string } }).error;

const owner = () => bed.signIn(bed.users.owner);

const invite = async (email: string, role: 'member' | 'readonly' = 'member') => {
  const response = await bed.request('/api/v1/workspace/invitations', {
    method: 'POST',
    session: owner(),
    body: { email, role },
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as { invitation: { id: string }; acceptUrl: string };
  return { id: body.invitation.id, token: body.acceptUrl.split('#')[1] ?? '' };
};

const roleOf = async (userId: string, workspaceId = bed.workspaces.a.id) => {
  const [row] = await bed.runtime.db
    .select({ role: schema.workspaceMembers.role })
    .from(schema.workspaceMembers)
    .where(
      and(
        eq(schema.workspaceMembers.workspaceId, workspaceId),
        eq(schema.workspaceMembers.userId, userId),
      ),
    );
  return row?.role;
};

describe('member administration', () => {
  it('lists members and open invitations for managers only', async () => {
    const list = await bed.request('/api/v1/workspace/members', { session: owner() });
    expect(list.status).toBe(200);
    const body = (await list.json()) as { members: { name: string; role: string }[] };
    expect(body.members.map((m) => m.role).sort()).toEqual(['member', 'owner', 'readonly']);
    const asMember = await bed.request('/api/v1/workspace/members', {
      session: bed.signIn(bed.users.member),
    });
    expect(asMember.status).toBe(403);
  });

  it('lets a member neither invite nor change roles nor remove', async () => {
    const session = bed.signIn(bed.users.member);
    const attempts = [
      bed.request('/api/v1/workspace/invitations', {
        method: 'POST',
        session,
        body: { email: 'freund@billjack.example', role: 'member' },
      }),
      bed.request(`/api/v1/workspace/members/${bed.users.member.id}`, {
        method: 'PATCH',
        session,
        body: { role: 'owner' },
      }),
      bed.request(`/api/v1/workspace/members/${bed.users.readonly.id}`, {
        method: 'DELETE',
        session,
      }),
    ];
    for (const response of await Promise.all(attempts)) expect(response.status).toBe(403);
    expect(await roleOf(bed.users.member.id)).toBe('member');
    expect(await roleOf(bed.users.readonly.id)).toBe('readonly');
  });

  it('lets readonly read but not write', async () => {
    const session = bed.signIn(bed.users.readonly);
    expect((await bed.request('/api/v1/audit', { session })).status).toBe(200);
    expect((await bed.request('/api/v1/probe/me', { session })).status).toBe(200);
    const write = await bed.request('/api/v1/probe/items', {
      method: 'POST',
      session,
      body: { name: 'Versuch' },
    });
    expect(write.status).toBe(403);
  });

  it('needs a fresh re-authentication for member changes', async () => {
    const stale = bed.signIn(bed.users.owner, {
      authenticatedAt: new Date(bed.clock.now().getTime() - REAUTH_MAX_AGE_MS - 1000),
    });
    const response = await bed.request('/api/v1/workspace/invitations', {
      method: 'POST',
      session: stale,
      body: { email: 'freund@billjack.example', role: 'member' },
    });
    expect(response.status).toBe(401);
    expect((await errorOf(response)).code).toBe('REAUTHENTICATION_REQUIRED');
  });

  it('invites only as member or readonly – owners arise by role change', async () => {
    const response = await bed.request('/api/v1/workspace/invitations', {
      method: 'POST',
      session: owner(),
      body: { email: 'chef@billjack.example', role: 'owner' },
    });
    expect(response.status).toBe(400);
  });

  it('never removes or demotes the last owner', async () => {
    const demote = await bed.request(`/api/v1/workspace/members/${bed.users.owner.id}`, {
      method: 'PATCH',
      session: owner(),
      body: { role: 'member' },
    });
    expect(demote.status).toBe(409);
    expect((await errorOf(demote)).code).toBe('LAST_OWNER');
    const remove = await bed.request(`/api/v1/workspace/members/${bed.users.owner.id}`, {
      method: 'DELETE',
      session: owner(),
    });
    expect(remove.status).toBe(409);
    expect(await roleOf(bed.users.owner.id)).toBe('owner');
  });

  it('keeps one owner when two owners demote each other at the same time', async () => {
    const promote = await bed.request(`/api/v1/workspace/members/${bed.users.member.id}`, {
      method: 'PATCH',
      session: owner(),
      body: { role: 'owner' },
    });
    expect(promote.status).toBe(200);
    for (let round = 0; round < 3; round += 1) {
      const [a, b] = await Promise.all([
        bed.request(`/api/v1/workspace/members/${bed.users.member.id}`, {
          method: 'PATCH',
          session: owner(),
          body: { role: 'member' },
        }),
        bed.request(`/api/v1/workspace/members/${bed.users.owner.id}`, {
          method: 'PATCH',
          session: bed.signIn(bed.users.member),
          body: { role: 'member' },
        }),
      ]);
      expect([a?.status, b?.status].sort()).toEqual([200, 409]);
      const owners = await bed.runtime.db
        .select()
        .from(schema.workspaceMembers)
        .where(
          and(
            eq(schema.workspaceMembers.workspaceId, bed.workspaces.a.id),
            eq(schema.workspaceMembers.role, 'owner'),
          ),
        );
      expect(owners).toHaveLength(1);
      // Restore: Jana owner, Tom owner again for the next round.
      const remaining =
        owners[0]?.userId === bed.users.owner.id ? owner() : bed.signIn(bed.users.member);
      const other = owners[0]?.userId === bed.users.owner.id ? bed.users.member : bed.users.owner;
      const back = await bed.request(`/api/v1/workspace/members/${other.id}`, {
        method: 'PATCH',
        session: remaining,
        body: { role: 'owner' },
      });
      expect(back.status).toBe(200);
    }
    // Back to the testbed's roles.
    const reset = await bed.request(`/api/v1/workspace/members/${bed.users.member.id}`, {
      method: 'PATCH',
      session: owner(),
      body: { role: 'member' },
    });
    expect(reset.status).toBe(200);
    await bed.settle();
    const events = await bed.inWorkspace(bed.workspaces.a, (ctx) =>
      ctx.db
        .select()
        .from(schema.outboxEvents)
        .where(eq(schema.outboxEvents.type, 'workspace.member_role_changed')),
    );
    expect(events.length).toBeGreaterThanOrEqual(5);
  });

  it('removes a member from another workspace only via 404', async () => {
    const response = await bed.request(`/api/v1/workspace/members/${bed.users.ownerB.id}`, {
      method: 'DELETE',
      session: owner(),
    });
    expect(response.status).toBe(404);
    expect(await roleOf(bed.users.ownerB.id, bed.workspaces.b.id)).toBe('owner');
  });
});

describe('invitations', () => {
  it('previews, accepts with a new account (then 2FA setup) and mails the link', async () => {
    const { token } = await invite('lena@nordlicht-webstudio.example');
    await bed.settle();
    const mail = bed.mailer.sent.find((m) => m.to === 'lena@nordlicht-webstudio.example');
    expect(mail?.text).toContain(`/invitation#${token}`);
    expect(bed.logLines.join('\n')).not.toContain(token);

    const preview = await bed.request(`/api/v1/invitations/${token}`);
    expect(preview.status).toBe(200);
    expect(await preview.json()).toEqual({
      workspaceName: 'Nordlicht Webstudio',
      email: 'lena@nordlicht-webstudio.example',
      role: 'member',
      accountExists: false,
    });
    const accept = await bed.request(`/api/v1/invitations/${token}/accept`, {
      method: 'POST',
      body: { name: 'Lena Brandt', password: 'erfundenes Passwort Lena 1' },
    });
    expect(accept.status).toBe(201);
    expect(await accept.json()).toEqual({ next: 'two_factor_setup' });
    expect(accept.headers.getSetCookie().some((c) => c.includes('session_token='))).toBe(true);
    const [user] = await bed.runtime.db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, 'lena@nordlicht-webstudio.example'));
    expect(await roleOf(user?.id ?? '')).toBe('member');

    // Used once – the second time it is simply not found.
    const twice = await bed.request(`/api/v1/invitations/${token}/accept`, {
      method: 'POST',
      body: { name: 'Lena Brandt', password: 'erfundenes Passwort Lena 1' },
    });
    expect(twice.status).toBe(404);
  });

  it('lets an existing account join after signing in – only with the invited address', async () => {
    const { token } = await invite('ownerb@billjack.example', 'readonly');
    const preview = await bed.request(`/api/v1/invitations/${token}`);
    expect(((await preview.json()) as { accountExists: boolean }).accountExists).toBe(true);
    // Accepting as "new account" is refused for an existing address.
    const asNew = await bed.request(`/api/v1/invitations/${token}/accept`, {
      method: 'POST',
      body: { name: 'Jemand', password: 'erfundenes Passwort 12345' },
    });
    expect(asNew.status).toBe(404);
    // Somebody else's session cannot redeem it.
    const wrongPerson = await bed.request(`/api/v1/invitations/${token}/join`, {
      method: 'POST',
      session: bed.signIn(bed.users.readonly),
    });
    expect(wrongPerson.status).toBe(404);
    const join = await bed.request(`/api/v1/invitations/${token}/join`, {
      method: 'POST',
      session: bed.signIn(bed.users.ownerB, { activeWorkspaceId: bed.workspaces.b.id }),
    });
    expect(join.status).toBe(200);
    expect(await roleOf(bed.users.ownerB.id)).toBe('readonly');
    // Restore the testbed.
    const removed = await bed.request(`/api/v1/workspace/members/${bed.users.ownerB.id}`, {
      method: 'DELETE',
      session: owner(),
    });
    expect(removed.status).toBe(204);
  });

  it('rejects expired, revoked, used, wrong-address and made-up links all alike', async () => {
    const expired = await invite('abgelaufen@billjack.example');
    const revoked = await invite('widerrufen@billjack.example');
    const revoke = await bed.request(`/api/v1/workspace/invitations/${revoked.id}`, {
      method: 'DELETE',
      session: owner(),
    });
    expect(revoke.status).toBe(204);
    const replaced = await invite('doppelt@billjack.example');
    await invite('doppelt@billjack.example'); // replaces the first one
    const wrongAddress = await invite('richtig@billjack.example');
    bed.clock.advance(INVITATION_TTL_MS - 60_000);
    const stillValid = await invite('noch-gueltig@billjack.example');
    bed.clock.advance(2 * 60_000);

    const answers: { status: number; body: unknown }[] = [];
    const record = async (response: Response) => {
      const error = (await response.json()) as { error: Record<string, unknown> };
      const { requestId: _requestId, ...rest } = error.error;
      answers.push({ status: response.status, body: rest });
    };
    for (const token of [
      expired.token,
      revoked.token,
      replaced.token,
      'A'.repeat(43),
      'kein-token',
    ]) {
      await record(await bed.request(`/api/v1/invitations/${token}`));
      await record(
        await bed.request(`/api/v1/invitations/${token}/accept`, {
          method: 'POST',
          body: { name: 'Fremd', password: 'erfundenes Passwort 12345' },
        }),
      );
    }
    await record(
      await bed.request(`/api/v1/invitations/${wrongAddress.token}/join`, {
        method: 'POST',
        session: bed.signIn(bed.users.member),
      }),
    );
    expect(answers.length).toBe(11);
    for (const answer of answers) expect(answer).toEqual(answers[0]);
    expect(answers[0]?.status).toBe(404);

    const valid = await bed.request(`/api/v1/invitations/${stillValid.token}`);
    expect(valid.status).toBe(200);
  });

  it('limits how often an address may look at invitation links', async () => {
    let last = 0;
    for (let attempt = 0; attempt < 21; attempt += 1) {
      last = (await bed.request(`/api/v1/invitations/${'B'.repeat(43)}`, { ip: '198.51.100.200' }))
        .status;
    }
    expect(last).toBe(429);
  });
});

describe('audit routes', () => {
  it('lists the log for readers and verifies the chain for managers', async () => {
    await bed.settle();
    const list = await bed.request('/api/v1/audit', { session: owner() });
    expect(list.status).toBe(200);
    const page = (await list.json()) as { items: { summary: string }[] };
    expect(page.items.length).toBeGreaterThan(0);
    const verify = await bed.request('/api/v1/audit/verify', { method: 'POST', session: owner() });
    expect(verify.status).toBe(200);
    expect(await verify.json()).toMatchObject({ ok: true });
    const asReader = await bed.request('/api/v1/audit/verify', {
      method: 'POST',
      session: bed.signIn(bed.users.readonly),
    });
    expect(asReader.status).toBe(403);
  });
});
