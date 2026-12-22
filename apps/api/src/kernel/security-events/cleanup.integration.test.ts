// The daily cleanup: security events after 180 days, dead invitations, ended sessions.
import { schema, uuidv7 } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestbed, type Testbed } from '../testing/testbed.ts';
import { cleanUpIdentity } from './cleanup-job.ts';
import { SECURITY_EVENT_RETENTION_DAYS } from './security-events.ts';

let bed: Testbed;

beforeAll(async () => {
  bed = await startTestbed();
}, 180_000);

afterAll(async () => {
  await bed?.close();
});

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const settings = { sessionIdleMs: 12 * HOUR, sessionMaxAgeMs: 14 * DAY };

describe('identity cleanup', () => {
  it('keeps security events for 180 days and removes older ones', async () => {
    const now = bed.clock.now().getTime();
    const event = (ageDays: number) => ({
      id: uuidv7(),
      kind: 'auth.signed_in',
      userId: bed.users.owner.id,
      occurredAt: new Date(now - ageDays * DAY),
      requestId: 'test',
    });
    const fresh = event(SECURITY_EVENT_RETENTION_DAYS - 1);
    const old = event(SECURITY_EVENT_RETENTION_DAYS + 1);
    await bed.runtime.db.insert(schema.securityEvents).values([fresh, old]);

    const user = bed.users.member.id;
    const session = (id: string, createdAgo: number, activeAgo: number) => ({
      id,
      token: `token-${id}`,
      userId: user,
      expiresAt: new Date(Date.now() + DAY),
      createdAt: new Date(now - createdAgo),
      updatedAt: new Date(now - activeAgo),
    });
    const alive = uuidv7();
    const idle = uuidv7();
    const tooOld = uuidv7();
    await bed.runtime.db
      .insert(schema.sessions)
      .values([
        session(alive, 2 * DAY, HOUR),
        session(idle, 2 * DAY, 13 * HOUR),
        session(tooOld, 15 * DAY, HOUR),
      ]);

    const invitation = (expiresIn: number, extra: object = {}) => ({
      id: uuidv7(),
      workspaceId: bed.workspaces.a.id,
      email: `einladung-${expiresIn}@billjack.example`,
      role: 'member' as const,
      tokenHash: uuidv7().replaceAll('-', '').padEnd(64, '0'),
      invitedBy: bed.users.owner.id,
      expiresAt: new Date(now + expiresIn),
      ...extra,
    });
    const open = invitation(DAY);
    const expired = invitation(-DAY);
    const revoked = invitation(DAY, { revokedAt: new Date(now - HOUR) });
    const accepted = invitation(-DAY, { acceptedAt: new Date(now - 2 * DAY) });
    await bed.runtime.db
      .insert(schema.workspaceInvitations)
      .values([open, expired, revoked, accepted]);

    await cleanUpIdentity(bed.runtime, settings);

    const events = await bed.runtime.db
      .select({ id: schema.securityEvents.id })
      .from(schema.securityEvents);
    expect(events.map((e) => e.id)).toContain(fresh.id);
    expect(events.map((e) => e.id)).not.toContain(old.id);
    const sessions = await bed.runtime.db
      .select({ id: schema.sessions.id })
      .from(schema.sessions)
      .where(eq(schema.sessions.userId, user));
    expect(sessions.map((s) => s.id)).toEqual([alive]);
    const invitations = await bed.runtime.db
      .select({ id: schema.workspaceInvitations.id })
      .from(schema.workspaceInvitations);
    expect(invitations.map((i) => i.id).sort()).toEqual([open.id, accepted.id].sort());
  });

  it('runs as a daily system job', () => {
    const job = bed.jobs.find((candidate) => candidate.name === 'kernel.identity_cleanup');
    expect(job?.scope).toBe('system');
    expect(job?.cron).toBe('41 3 * * *');
  });
});
