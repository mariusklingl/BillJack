// Acceptance: audit log (R-GOBD-01/02) – one entry per event, hash chain, verification,
// immutability, read service.
import { kernelEvents } from '@billjack/contracts';
import { createDatabase, schema, uuidv7 } from '@billjack/db';
import { asc, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runAsSystem } from '../ctx/unit-of-work.ts';
import { startTestbed, type Testbed } from '../testing/testbed.ts';
import { listAuditEntries, verifyChain } from './audit-log.ts';

let bed: Testbed;

beforeAll(async () => {
  bed = await startTestbed();
  const owner = bed.signIn(bed.users.owner);
  const member = bed.signIn(bed.users.member);
  for (const [session, name] of [
    [owner, 'Website Relaunch'],
    [member, 'Wartungsvertrag'],
    [owner, 'Logo Entwurf'],
  ] as const) {
    // Events of one millisecond have no defined order (UUIDv7 with random tail): one second apart.
    bed.clock.advance(1000);
    const response = await bed.request('/api/v1/probe/items', {
      method: 'POST',
      session,
      body: { name },
    });
    expect(response.status).toBe(201);
  }
  const ownerB = bed.signIn(bed.users.ownerB, { activeWorkspaceId: bed.workspaces.b.id });
  await bed.request('/api/v1/probe/items', {
    method: 'POST',
    session: ownerB,
    body: { name: 'Buchungsanfrage' },
  });
  await bed.settle();
}, 180_000);

afterAll(async () => {
  await bed?.close();
});

const auditRows = (workspaceId: string) =>
  bed.inWorkspace(
    workspaceId === bed.workspaces.a.id ? bed.workspaces.a : bed.workspaces.b,
    (ctx) => ctx.db.select().from(schema.auditLog).orderBy(asc(schema.auditLog.seq)),
  );

describe('audit log (R-GOBD-01)', () => {
  it('writes exactly one entry per event, numbered without gaps', async () => {
    const events = await runAsSystem(bed.runtime, 'test', (system) =>
      system.db.select().from(schema.outboxEvents),
    );
    const rows = await auditRows(bed.workspaces.a.id);
    const eventsA = events.filter((event) => event.workspaceId === bed.workspaces.a.id);
    expect(rows).toHaveLength(eventsA.length);
    expect(new Set(rows.map((row) => row.eventId))).toEqual(new Set(eventsA.map((e) => e.id)));
    expect(rows.map((row) => row.seq)).toEqual(rows.map((_, index) => index + 1));
    expect(rows[0]?.prevHash).toBe('0'.repeat(64));
    // Workspace B has a chain of its own.
    expect((await auditRows(bed.workspaces.b.id)).map((row) => row.seq)).toEqual([1]);
  });

  it('writes nothing twice when a delivery is repeated', async () => {
    const before = await auditRows(bed.workspaces.a.id);
    const [first] = before;
    const { deliverEvent } = await import('../events/dispatcher.ts');
    expect(
      await deliverEvent(bed.runtime, bed.handlers, {
        eventId: first?.eventId,
        workspaceId: bed.workspaces.a.id,
        handler: 'kernel.audit',
      }),
    ).toBe('already_delivered');
    expect(await auditRows(bed.workspaces.a.id)).toHaveLength(before.length);
  });

  it('refuses UPDATE and DELETE for the app role', async () => {
    await expect(
      bed.inWorkspace(bed.workspaces.a, (ctx) =>
        ctx.db.update(schema.auditLog).set({ summary: 'geändert' }),
      ),
    ).rejects.toThrow();
    await expect(
      bed.inWorkspace(bed.workspaces.a, (ctx) => ctx.db.delete(schema.auditLog)),
    ).rejects.toThrow();
  });
});

describe('verifyChain (R-GOBD-02)', () => {
  it('confirms an intact chain', async () => {
    const result = await bed.inWorkspace(bed.workspaces.a, (ctx) => verifyChain(ctx));
    expect(result).toEqual({ ok: true, entries: 3 });
  });

  it('reports the first manipulated entry (superuser, trigger disabled)', async () => {
    const admin = createDatabase(bed.database.adminUrl);
    try {
      await admin.db.transaction(async (tx) => {
        await tx.execute(sql`alter table audit_log disable trigger user`);
        await tx.execute(
          sql`update audit_log set summary = 'Nachträglich geändert' where workspace_id = ${bed.workspaces.a.id} and seq = 2`,
        );
        await tx.execute(sql`alter table audit_log enable trigger user`);
      });
    } finally {
      await admin.close();
    }
    const result = await bed.inWorkspace(bed.workspaces.a, (ctx) => verifyChain(ctx));
    expect(result).toMatchObject({ ok: false, brokenAtSeq: 2 });
    // The other workspace is untouched.
    const other = await bed.inWorkspace(bed.workspaces.b, (ctx) => verifyChain(ctx));
    expect(other.ok).toBe(true);
  });
});

describe('listAuditEntries', () => {
  it('pages newest first with a cursor and names the actor', async () => {
    const first = await bed.inWorkspace(bed.workspaces.a, (ctx) =>
      listAuditEntries(ctx, { limit: 2 }),
    );
    expect(first.items.map((entry) => entry.seq)).toEqual([3, 2]);
    expect(first.items[0]?.actor).toMatchObject({ kind: 'user', name: 'Jana Petersen' });
    expect(first.nextCursor).toBeTruthy();
    const second = await bed.inWorkspace(bed.workspaces.a, (ctx) =>
      listAuditEntries(ctx, { limit: 2, cursor: first.nextCursor }),
    );
    expect(second.items.map((entry) => entry.seq)).toEqual([1]);
    expect(second.nextCursor).toBeUndefined();
  });

  it('filters by actor and rejects invalid queries', async () => {
    const page = await bed.inWorkspace(bed.workspaces.a, (ctx) =>
      listAuditEntries(ctx, { actorId: bed.users.member.id }),
    );
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.actor.name).toBe('Tom Berger');
    await expect(
      bed.inWorkspace(bed.workspaces.a, (ctx) => listAuditEntries(ctx, { limit: 'viele' })),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
  });

  it('shows the values of owner-only settings to those who manage the workspace, not to everyone who reads', async () => {
    const entityId = uuidv7();
    await bed.inWorkspace(bed.workspaces.b, (ctx) =>
      ctx.emit(
        kernelEvents.NumberSequenceChanged,
        { type: 'offer', nextValue: 1001, format: 'AN-%NUMBER' },
        {
          entity: { type: 'mail_account', id: entityId },
          summary: 'E-Mail-Postfach geändert',
          diff: { smtpHost: { from: 'mail.alt.example', to: 'mail.neu.example' } },
        },
      ),
    );
    await bed.settle();
    const read = (role: 'owner' | 'readonly') =>
      bed.inWorkspace(
        bed.workspaces.b,
        (ctx) => listAuditEntries(ctx, { entityId, limit: 1 }),
        role,
      );
    const forOwner = (await read('owner')).items[0];
    expect(forOwner?.diff).toEqual({
      smtpHost: { from: 'mail.alt.example', to: 'mail.neu.example' },
    });
    const forReader = (await read('readonly')).items[0];
    expect(forReader?.summary).toBe('E-Mail-Postfach geändert');
    expect(forReader?.diff).toBeUndefined();
    expect(JSON.stringify(forReader)).not.toContain('mail.neu.example');
  });
});
