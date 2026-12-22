// Acceptance: number ranges R-NUM-01…04 against a real database.
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runAsSystem } from '../ctx/unit-of-work.ts';
import { startTestbed, type Testbed } from '../testing/testbed.ts';
import { numbering, numberSequenceEntityId } from './numbering.ts';

let bed: Testbed;

beforeAll(async () => {
  bed = await startTestbed();
  await bed.inWorkspace(bed.workspaces.a, (ctx) =>
    numbering.change(ctx, 'invoice', { format: 'RE-%YYYY-%NUMBER', nextValue: 1001 }),
  );
  await bed.inWorkspace(bed.workspaces.b, (ctx) =>
    numbering.change(ctx, 'invoice', { format: 'FW%YY%MM-%NUMBER', nextValue: 1500 }),
  );
}, 180_000);

afterAll(async () => {
  await bed?.close();
});

describe('NumberingService', () => {
  it('R-NUM-01: twenty parallel next() calls never hand out the same number', async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        bed.inWorkspace(bed.workspaces.a, (ctx) => numbering.next(ctx, 'invoice')),
      ),
    );
    const values = results.map((result) => result.value).sort((a, b) => a - b);
    expect(values).toEqual(Array.from({ length: 20 }, (_, index) => index + 1001));
    expect(new Set(results.map((result) => result.formatted)).size).toBe(20);
  });

  it('R-NUM-02: a rolled-back transaction consumes no number', async () => {
    const before = await bed.inWorkspace(bed.workspaces.a, (ctx) => numbering.get(ctx, 'invoice'));
    await expect(
      bed.inWorkspace(bed.workspaces.a, async (ctx) => {
        await numbering.next(ctx, 'invoice');
        throw new Error('finalizing failed');
      }),
    ).rejects.toThrow('finalizing failed');
    const after = await bed.inWorkspace(bed.workspaces.a, (ctx) => numbering.get(ctx, 'invoice'));
    expect(after.nextValue).toBe(before.nextValue);
    const next = await bed.inWorkspace(bed.workspaces.a, (ctx) => numbering.next(ctx, 'invoice'));
    expect(next.value).toBe(before.nextValue);
  });

  it('R-NUM-03: formats with the business date of the workspace (Europe/Berlin)', async () => {
    // 23:30 UTC on New Year's Eve is already 2027 in Berlin.
    bed.clock.set('2026-12-31T23:30:00.000Z');
    const result = await bed.inWorkspace(bed.workspaces.b, (ctx) => numbering.next(ctx, 'invoice'));
    expect(result).toEqual({ value: 1500, formatted: 'FW2701-1500' });
    bed.clock.set('2027-03-05T09:30:00.000Z');
  });

  it('R-NUM-03: the date variables take the date of the document when one is given', async () => {
    bed.clock.set('2027-01-02T09:30:00.000Z');
    const result = await bed.inWorkspace(bed.workspaces.b, (ctx) =>
      numbering.next(ctx, 'invoice', { date: '2026-12-30' }),
    );
    expect(result.formatted).toMatch(/^FW2612-\d+$/);
    bed.clock.set('2027-03-05T09:30:00.000Z');
  });

  it('R-NUM-03: rejects an invalid format', async () => {
    for (const format of ['RE-%YYYY', 'RE-%NUMBER-%NUMBER', 'RE-%FOO-%NUMBER', '']) {
      await expect(
        bed.inWorkspace(bed.workspaces.a, (ctx) =>
          numbering.change(ctx, 'contact', { format, nextValue: 1001 }),
        ),
      ).rejects.toMatchObject({ status: 422, code: 'RULE_VIOLATION' });
    }
  });

  it('R-NUM-04: the next number can be raised but never lowered', async () => {
    const current = await bed.inWorkspace(bed.workspaces.a, (ctx) => numbering.get(ctx, 'invoice'));
    const nextValue = current.nextValue;
    await expect(
      bed.inWorkspace(bed.workspaces.a, (ctx) =>
        numbering.change(ctx, 'invoice', { format: 'RE-%YYYY-%NUMBER', nextValue: nextValue - 1 }),
      ),
    ).rejects.toMatchObject({ code: 'RULE_VIOLATION', details: { rule: 'R-NUM-04' } });
    // Also the database refuses, even for code that bypasses the service.
    await expect(
      bed.inWorkspace(bed.workspaces.a, (ctx) =>
        ctx.db.update(schema.numberSequences).set({ nextValue: 1 }),
      ),
    ).rejects.toThrow();

    await bed.inWorkspace(bed.workspaces.a, (ctx) =>
      numbering.change(ctx, 'invoice', { format: 'R%YY-%NUMBER', nextValue: nextValue + 100 }),
    );
    const next = await bed.inWorkspace(bed.workspaces.a, (ctx) => numbering.next(ctx, 'invoice'));
    expect(next).toEqual({ value: nextValue + 100, formatted: `R27-${nextValue + 100}` });
  });

  it('emits numbering.sequence_changed with a stable entity ID and a diff', async () => {
    const events = await runAsSystem(bed.runtime, 'test', (system) =>
      system.db.select().from(schema.outboxEvents),
    );
    const changes = events.filter(
      (event) =>
        event.type === 'numbering.sequence_changed' && event.workspaceId === bed.workspaces.a.id,
    );
    expect(changes).toHaveLength(2);
    expect(
      changes.every((e) => e.entityId === numberSequenceEntityId(bed.workspaces.a.id, 'invoice')),
    ).toBe(true);
    expect(changes[1]?.diff).toMatchObject({
      format: { from: 'RE-%YYYY-%NUMBER', to: 'R%YY-%NUMBER' },
    });
  });

  it('needs the manage permission to change a range', async () => {
    await expect(
      bed.inWorkspace(
        bed.workspaces.a,
        (ctx) => numbering.change(ctx, 'product', { format: 'P-%NUMBER', nextValue: 1001 }),
        'member',
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('R-NUM-03: a workspace that never changed a range gets the default', async () => {
    const seen = await bed.inWorkspace(bed.workspaces.a, (ctx) => numbering.get(ctx, 'product'));
    expect(seen).toEqual({ format: 'P-%NUMBER', nextValue: 1001 });
    const first = await bed.inWorkspace(bed.workspaces.a, (ctx) => numbering.next(ctx, 'product'));
    expect(first).toEqual({ value: 1001, formatted: 'P-1001' });
    const second = await bed.inWorkspace(bed.workspaces.a, (ctx) => numbering.next(ctx, 'product'));
    expect(second).toEqual({ value: 1002, formatted: 'P-1002' });
  });

  it('R-NUM-01/02: twenty parallel first draws on a fresh range stay gapless and distinct', async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        bed.inWorkspace(bed.workspaces.a, (ctx) => numbering.next(ctx, 'correction')),
      ),
    );
    const values = results.map((result) => result.value).sort((a, b) => a - b);
    expect(values).toEqual(Array.from({ length: 20 }, (_, index) => index + 1001));
  });

  it('R-NUM-04: lowering below the default is refused while no row exists yet', async () => {
    await expect(
      bed.inWorkspace(bed.workspaces.b, (ctx) =>
        numbering.change(ctx, 'product', { format: 'P-%NUMBER', nextValue: 5 }),
      ),
    ).rejects.toMatchObject({ code: 'RULE_VIOLATION', details: { rule: 'R-NUM-04' } });
  });

  it('R-NUM-05: the start value can be set below the default while the range handed out no number', async () => {
    // Workspace b has taken no offer number yet.
    await bed.inWorkspace(bed.workspaces.b, (ctx) => numbering.setStart(ctx, 'offer', 2000));
    await bed.inWorkspace(bed.workspaces.b, (ctx) => numbering.setStart(ctx, 'offer', 454));
    expect(
      await bed.inWorkspace(bed.workspaces.b, (ctx) => numbering.get(ctx, 'offer')),
    ).toMatchObject({ nextValue: 454 });
    const first = await bed.inWorkspace(bed.workspaces.b, (ctx) => numbering.next(ctx, 'offer'));
    expect(first.value).toBe(454);
  });

  it('R-NUM-04: after the first number the start value only goes up – service and database refuse', async () => {
    await expect(
      bed.inWorkspace(bed.workspaces.b, (ctx) => numbering.setStart(ctx, 'offer', 100)),
    ).rejects.toMatchObject({ code: 'RULE_VIOLATION', details: { rule: 'R-NUM-04' } });
    await expect(
      bed.inWorkspace(bed.workspaces.b, (ctx) =>
        ctx.db
          .update(schema.numberSequences)
          .set({ nextValue: 100 })
          .where(eq(schema.numberSequences.type, 'offer')),
      ),
    ).rejects.toThrow();
    await bed.inWorkspace(bed.workspaces.b, (ctx) => numbering.setStart(ctx, 'offer', 900));
    const next = await bed.inWorkspace(bed.workspaces.b, (ctx) => numbering.next(ctx, 'offer'));
    expect(next.value).toBe(900);
  });

  it('R-NUM-01: numbers a record carries already are stepped over, never handed out twice', async () => {
    const before = await bed.inWorkspace(bed.workspaces.b, (ctx) => numbering.get(ctx, 'offer'));
    const start = before.nextValue;
    const inUse = new Set([`AN-${start}`, `AN-${start + 1}`, `AN-${start + 3}`]);
    const isTaken = (formatted: string): Promise<boolean> => Promise.resolve(inUse.has(formatted));
    await bed.inWorkspace(bed.workspaces.b, (ctx) =>
      numbering.change(ctx, 'offer', { format: 'AN-%NUMBER', nextValue: start }),
    );
    const first = await bed.inWorkspace(bed.workspaces.b, (ctx) =>
      numbering.next(ctx, 'offer', { isTaken }),
    );
    expect(first).toEqual({ value: start + 2, formatted: `AN-${start + 2}` });
    const second = await bed.inWorkspace(bed.workspaces.b, (ctx) =>
      numbering.next(ctx, 'offer', { isTaken }),
    );
    expect(second.value).toBe(start + 4);
  });

  it('R-NUM-05: setting a start value needs the right to manage and a positive integer', async () => {
    await expect(
      bed.inWorkspace(bed.workspaces.b, (ctx) => numbering.setStart(ctx, 'correction', 0)),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
    await expect(
      bed.inWorkspace(
        bed.workspaces.b,
        (ctx) => numbering.setStart(ctx, 'correction', 10),
        'readonly',
      ),
    ).rejects.toMatchObject({ status: 403 });
  });
});
