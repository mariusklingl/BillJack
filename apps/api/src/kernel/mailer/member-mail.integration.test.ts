// System mail to a member of a workspace and the read-only view of a job as one member
// against a real PostgreSQL: the recipient is always the sign-in address of a member,
// a locked person or a stranger gets nothing, an error of the mail server never carries the
// address, and the view of a member records nothing and is no more than their role allows.
import { eq } from 'drizzle-orm';
import { digestEvents } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { z } from 'zod';
import type { WorkspaceJob } from '../contract.ts';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { clockFor } from '../clock.ts';
import { readingAs } from '../ctx/unit-of-work.ts';
import { startTestbed, type Testbed } from '../testing/testbed.ts';
import {
  deliverToMember,
  enqueueToMember,
  findMailableMember,
  instanceUrl,
  MemberMailError,
  systemMailConfigured,
} from './member-mail.ts';

let bed: Testbed;
let unconfigured: Testbed;

const noopJob: WorkspaceJob<Record<string, never>> = {
  name: 'probe.noop',
  scope: 'workspace',
  schema: z.object({}).strict(),
  handle: () => Promise.resolve(),
};

const mail = { subject: 'BillJack: 1 offener Punkt', text: 'Hallo', html: '<p>Hallo</p>' };

beforeAll(async () => {
  bed = await startTestbed();
  unconfigured = await startTestbed({ mailConfigured: false });
}, 240_000);

afterAll(async () => {
  await bed?.close();
  await unconfigured?.close();
});

describe('findMailableMember', () => {
  it('finds a member with the role in this workspace', async () => {
    const { owner, readonly } = bed.users;
    await bed.inWorkspace(bed.workspaces.a, async (ctx) => {
      expect(await findMailableMember(ctx, owner.id)).toEqual({ userId: owner.id, role: 'owner' });
      expect(await findMailableMember(ctx, readonly.id)).toEqual({
        userId: readonly.id,
        role: 'readonly',
      });
    });
  });

  it('finds nobody who is no member of this workspace', async () => {
    await bed.inWorkspace(bed.workspaces.a, async (ctx) => {
      expect(await findMailableMember(ctx, bed.users.ownerB.id)).toBeNull();
      expect(await findMailableMember(ctx, '0190a000-0000-7000-8000-00000000dead')).toBeNull();
    });
  });

  it('finds nobody who is locked', async () => {
    await bed.runtime.db
      .update(schema.users)
      .set({ disabledAt: new Date('2027-03-01T00:00:00Z') })
      .where(eq(schema.users.id, bed.users.member.id));
    try {
      await bed.inWorkspace(bed.workspaces.a, async (ctx) => {
        expect(await findMailableMember(ctx, bed.users.member.id)).toBeNull();
      });
    } finally {
      await bed.runtime.db
        .update(schema.users)
        .set({ disabledAt: null })
        .where(eq(schema.users.id, bed.users.member.id));
    }
  });
});

describe('deliverToMember', () => {
  it('sends to the sign-in address of the member – the caller never names an address', async () => {
    bed.mailer.clear();
    await bed.inWorkspace(bed.workspaces.a, (ctx) =>
      deliverToMember(ctx, bed.users.owner.id, mail),
    );
    expect(bed.mailer.sent).toEqual([{ ...mail, to: 'owner@billjack.example' }]);
  });

  it('refuses a person of another workspace and sends nothing', async () => {
    bed.mailer.clear();
    await expect(
      bed.inWorkspace(bed.workspaces.a, (ctx) => deliverToMember(ctx, bed.users.ownerB.id, mail)),
    ).rejects.toMatchObject({ name: 'MemberMailError', reason: 'not_a_member' });
    expect(bed.mailer.sent).toEqual([]);
  });

  it('says "not configured" when the instance has no mail server', async () => {
    await expect(
      unconfigured.inWorkspace(unconfigured.workspaces.a, async (ctx) => {
        expect(systemMailConfigured(ctx)).toBe(false);
        await deliverToMember(ctx, unconfigured.users.owner.id, mail);
      }),
    ).rejects.toMatchObject({ reason: 'not_configured' });
    expect(unconfigured.mailer.sent).toEqual([]);
  });

  it('turns an error of the mail server into "rejected" without its text or the address', async () => {
    const spy = vi
      .spyOn(bed.mailer, 'send')
      .mockRejectedValueOnce(new Error('550 mailbox owner@billjack.example unavailable'));
    const error = await bed
      .inWorkspace(bed.workspaces.a, (ctx) => deliverToMember(ctx, bed.users.owner.id, mail))
      .catch((caught: unknown) => caught);
    spy.mockRestore();
    expect(error).toBeInstanceOf(MemberMailError);
    expect(error).toMatchObject({ reason: 'rejected' });
    expect(String(error)).not.toContain('billjack.example');
    expect(error).not.toHaveProperty('cause');
  });
});

describe('enqueueToMember', () => {
  it('queues the mail in the unit of work; the worker sends it to the sign-in address', async () => {
    bed.mailer.clear();
    await bed.inWorkspace(bed.workspaces.a, (ctx) =>
      enqueueToMember(ctx, bed.users.member.id, mail),
    );
    expect(bed.mailer.sent).toEqual([]);
    await bed.settle();
    expect(bed.mailer.sent).toEqual([{ ...mail, to: 'member@billjack.example' }]);
  });

  it('queues nothing when the unit of work fails afterwards (no commit, no mail)', async () => {
    bed.mailer.clear();
    await expect(
      bed.inWorkspace(bed.workspaces.a, async (ctx) => {
        await enqueueToMember(ctx, bed.users.member.id, mail);
        throw new Error('rolled back');
      }),
    ).rejects.toThrow('rolled back');
    await bed.settle();
    expect(bed.mailer.sent).toEqual([]);
  });

  it('refuses a stranger and an instance without mail server', async () => {
    await expect(
      bed.inWorkspace(bed.workspaces.a, (ctx) => enqueueToMember(ctx, bed.users.ownerB.id, mail)),
    ).rejects.toMatchObject({ reason: 'not_a_member' });
    await expect(
      unconfigured.inWorkspace(unconfigured.workspaces.a, (ctx) =>
        enqueueToMember(ctx, unconfigured.users.owner.id, mail),
      ),
    ).rejects.toMatchObject({ reason: 'not_configured' });
  });
});

describe('instanceUrl', () => {
  it('is the public address of the instance without a trailing slash', async () => {
    await bed.inWorkspace(bed.workspaces.a, (ctx) => {
      expect(instanceUrl(ctx)).toBe('https://billjack.example');
      return Promise.resolve();
    });
  });
});

describe('readingAs', () => {
  it('sees what the role of the member allows – no more than the job (owner) would', async () => {
    await bed.inWorkspace(bed.workspaces.a, (ctx) => {
      const view = readingAs(ctx, { userId: bed.users.readonly.id, role: 'readonly' });
      expect(view.role).toBe('readonly');
      expect(view.can('read')).toBe(true);
      expect(view.can('write')).toBe(false);
      expect(view.can('manage')).toBe(false);
      expect(ctx.can('manage')).toBe(true);
      const member = readingAs(ctx, { userId: bed.users.member.id, role: 'member' });
      expect(member.can('write')).toBe(true);
      expect(member.can('manage')).toBe(false);
      return Promise.resolve();
    });
  });

  it('acts as the member for sources that look for "my" entries, in the same workspace and transaction', async () => {
    await bed.inWorkspace(bed.workspaces.a, (ctx) => {
      const view = readingAs(ctx, { userId: bed.users.member.id, role: 'member' });
      expect(view.actor).toMatchObject({ kind: 'user', userId: bed.users.member.id });
      expect(view.workspaceId).toBe(ctx.workspaceId);
      expect(view.db).toBe(ctx.db);
      return Promise.resolve();
    });
  });

  it('records nothing and queues nothing in the name of the member', async () => {
    await bed.inWorkspace(bed.workspaces.a, async (ctx) => {
      const view = readingAs(ctx, { userId: bed.users.member.id, role: 'member' });
      await expect(
        view.emit(
          digestEvents.DigestFailed,
          { userId: bed.users.member.id, period: '2027-W09', failure: 'delivery_failed' },
          { entity: { type: 'digest_run', id: bed.users.member.id }, summary: 'Test' },
        ),
      ).rejects.toThrow('records nothing');
      await expect(view.enqueue(noopJob, {})).rejects.toThrow('queues nothing');
    });
  });

  it('is for jobs only – a request keeps the role of its session', async () => {
    await bed.inWorkspace(bed.workspaces.a, (ctx) => {
      const asUser = {
        ...ctx,
        actor: { kind: 'user' as const, userId: bed.users.member.id, sessionId: 'session-1' },
        role: 'member' as const,
      };
      expect(() => readingAs(asUser, { userId: bed.users.owner.id, role: 'owner' })).toThrow(
        'Only a job',
      );
      return Promise.resolve();
    });
  });

  it('keeps the clock of the workspace', async () => {
    await bed.inWorkspace(bed.workspaces.a, (ctx) => {
      const view = readingAs(ctx, { userId: bed.users.member.id, role: 'member' });
      expect(view.clock.today()).toBe(clockFor('Europe/Berlin', bed.clock.now).today());
      return Promise.resolve();
    });
  });
});
