// Activities (PLT-06, CON-09): what happened to a contact or a document, kept
// in one table so that a timeline reads the same for everything. Written from events by the
// handlers of the search module through `recordActivity`; never changed, never deleted (the
// migration `search_guards` makes the database refuse it). An activity holds ids, a time, the
// actor and a few fixed facts – no names, no texts of documents.
import {
  activityListResponseSchema,
  activityRefSchema,
  type Activity,
  type ActivityKind,
  type ActivityListQuery,
  type ActivityListResponse,
  type ActivityRef,
  type ActivityEntityType,
  type ActorKind,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, count, desc, eq, or, sql } from 'drizzle-orm';
import type { Ctx } from '../contract.ts';

const { activities } = schema;
type ActivityRow = typeof activities.$inferSelect;

export interface ActivityInput {
  readonly entityType: ActivityEntityType;
  readonly entityId: string;
  /** The contact a document belongs to; the activity shows on its timeline, too. */
  readonly contactId: string | null;
  readonly kind: ActivityKind;
  /** When it happened (the event's time). */
  readonly occurredAt: Date;
  readonly actor: { readonly kind: ActorKind; readonly id?: string; readonly label?: string };
  /** The event it was written from: with the record it makes a second run write nothing. */
  readonly sourceEventId: string;
  readonly ref?: ActivityRef;
}

/**
 * Writes one activity. A second call for the same event and record writes nothing and returns
 * `false`. The reference is checked against its schema: only the known small facts get through.
 */
export async function recordActivity(ctx: Ctx, input: ActivityInput): Promise<boolean> {
  const ref = activityRefSchema.parse(input.ref ?? {});
  const inserted = await ctx.db
    .insert(activities)
    .values({
      workspaceId: ctx.workspaceId,
      entityType: input.entityType,
      entityId: input.entityId,
      contactId: input.contactId,
      kind: input.kind,
      occurredAt: input.occurredAt,
      actorKind: input.actor.kind,
      actorId: input.actor.id ?? null,
      actorLabel: input.actor.kind === 'job' ? (input.actor.label ?? null) : null,
      sourceEventId: input.sourceEventId,
      ref,
    })
    .onConflictDoNothing()
    .returning({ id: activities.id });
  return inserted.length > 0;
}

function activityOf(row: ActivityRow): Activity {
  return {
    id: row.id,
    entityType: row.entityType,
    entityId: row.entityId,
    contactId: row.contactId,
    kind: row.kind,
    occurredAt: row.occurredAt.toISOString(),
    actor: {
      kind: row.actorKind,
      ...(row.actorId === null ? {} : { id: row.actorId }),
      ...(row.actorLabel === null ? {} : { label: row.actorLabel }),
    },
    ref: activityRefSchema.parse(row.ref),
  };
}

/**
 * The activities of a contact, invoice or receipt, newest first (ties: the later one first). A
 * contact's list also holds those of its documents. Another workspace's record is just empty.
 */
export async function listActivities(
  ctx: Ctx,
  query: ActivityListQuery,
): Promise<ActivityListResponse> {
  const own = and(
    eq(activities.workspaceId, ctx.workspaceId),
    eq(activities.entityType, query.entityType),
  );
  const about =
    query.entityType === 'contact'
      ? or(
          and(own, eq(activities.entityId, query.entityId)),
          and(
            eq(activities.workspaceId, ctx.workspaceId),
            eq(activities.contactId, query.entityId),
          ),
        )
      : and(own, eq(activities.entityId, query.entityId));
  const rows = await ctx.db
    .select()
    .from(activities)
    .where(about)
    .orderBy(desc(activities.occurredAt), desc(activities.id))
    .limit(query.limit);
  const [total] = await ctx.db.select({ total: count() }).from(activities).where(about);
  return activityListResponseSchema.parse({
    items: rows.map(activityOf),
    total: total?.total ?? 0,
  });
}

/** The contact of an activity's record, if an earlier activity of it named one. */
export async function contactOfRecord(
  ctx: Ctx,
  entityType: ActivityEntityType,
  entityId: string,
): Promise<string | null> {
  const [row] = await ctx.db
    .select({ contactId: activities.contactId })
    .from(activities)
    .where(
      and(
        eq(activities.workspaceId, ctx.workspaceId),
        eq(activities.entityType, entityType),
        eq(activities.entityId, entityId),
        sql`${activities.contactId} is not null`,
      ),
    )
    .limit(1);
  return row?.contactId ?? null;
}
