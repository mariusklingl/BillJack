// The audit log: one entry per event, chained by hash per workspace (R-GOBD-01/02).
// Written only by the kernel handler `kernel.audit`; read through `listAuditEntries`.
import {
  auditPageSchema,
  auditQuerySchema,
  type AuditEntry,
  type ActorKind,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { alias } from 'drizzle-orm/pg-core';
import { and, asc, desc, eq, gt, lt, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Ctx } from '../contract.ts';
import { AppError } from '../errors.ts';
import type { KernelHandler, StoredEvent } from '../events/handlers.ts';
import { auditEntryHash, GENESIS_HASH, type AuditHashInput } from './hash.ts';

export const AUDIT_HANDLER_NAME = 'kernel.audit';

type AuditRow = typeof schema.auditLog.$inferSelect;

function hashInput(row: Omit<AuditRow, 'id' | 'prevHash' | 'hash'>): AuditHashInput {
  return {
    workspaceId: row.workspaceId,
    seq: row.seq,
    occurredAt: row.occurredAt.toISOString(),
    actorKind: row.actorKind,
    actorId: row.actorId,
    actorLabel: row.actorLabel,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    summary: row.summary,
    diff: row.diff,
    requestId: row.requestId,
    eventId: row.eventId,
  };
}

/** Appends the entry for one event. Serialised per workspace by the lock on the chain head. */
export async function appendAuditEntry(ctx: Ctx, event: StoredEvent): Promise<void> {
  await ctx.db
    .insert(schema.auditChainHeads)
    .values({ workspaceId: ctx.workspaceId, lastSeq: 0, lastHash: GENESIS_HASH })
    .onConflictDoNothing();
  const [head] = await ctx.db
    .select()
    .from(schema.auditChainHeads)
    .where(eq(schema.auditChainHeads.workspaceId, ctx.workspaceId))
    .for('update');
  if (!head) throw new Error('Audit chain head is missing');

  const entry = {
    workspaceId: ctx.workspaceId,
    seq: head.lastSeq + 1,
    occurredAt: event.occurredAt,
    actorKind: event.actorKind,
    actorId: event.actorId,
    actorLabel: event.actorLabel,
    action: event.type,
    entityType: event.entityType,
    entityId: event.entityId,
    summary: event.summary,
    diff: event.diff ?? null,
    requestId: event.requestId,
    eventId: event.id,
  };
  const hash = auditEntryHash(head.lastHash, hashInput(entry));
  await ctx.db.insert(schema.auditLog).values({ ...entry, prevHash: head.lastHash, hash });
  await ctx.db
    .update(schema.auditChainHeads)
    .set({ lastSeq: entry.seq, lastHash: hash })
    .where(eq(schema.auditChainHeads.workspaceId, ctx.workspaceId));
}

/** The kernel's handler for every event. */
export const auditHandler: KernelHandler = {
  name: AUDIT_HANDLER_NAME,
  accepts: () => true,
  run: appendAuditEntry,
};

export interface ChainVerification {
  readonly ok: boolean;
  readonly entries: number;
  /** First sequence number whose link or hash does not match. */
  readonly brokenAtSeq?: number;
}

/** Recomputes the whole chain of the workspace and reports the first broken entry. */
export async function verifyChain(ctx: Ctx, batchSize = 500): Promise<ChainVerification> {
  let expectedSeq = 1;
  let prevHash = GENESIS_HASH;
  let entries = 0;
  for (;;) {
    const rows = await ctx.db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.workspaceId, ctx.workspaceId),
          gt(schema.auditLog.seq, expectedSeq - 1),
        ),
      )
      .orderBy(asc(schema.auditLog.seq))
      .limit(batchSize);
    for (const row of rows) {
      if (
        row.seq !== expectedSeq ||
        row.prevHash !== prevHash ||
        row.hash !== auditEntryHash(prevHash, hashInput(row))
      ) {
        return { ok: false, entries, brokenAtSeq: expectedSeq };
      }
      prevHash = row.hash;
      expectedSeq += 1;
      entries += 1;
    }
    if (rows.length < batchSize) break;
  }

  // The head must point at the last entry: a deleted tail would otherwise go unnoticed.
  const [head] = await ctx.db
    .select()
    .from(schema.auditChainHeads)
    .where(eq(schema.auditChainHeads.workspaceId, ctx.workspaceId));
  // Entries without a head: the head was removed (the database refuses that for the app role).
  if (head ? head.lastSeq !== entries || head.lastHash !== prevHash : entries > 0) {
    return { ok: false, entries, brokenAtSeq: entries + 1 };
  }
  return { ok: true, entries };
}

const cursorSchema = z.string().regex(/^[1-9]\d{0,15}$/);

const encodeCursor = (seq: number): string => Buffer.from(String(seq)).toString('base64url');

function decodeCursor(cursor: string): number {
  const parsed = cursorSchema.safeParse(Buffer.from(cursor, 'base64url').toString('utf8'));
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Invalid cursor', {
      issues: [{ path: 'cursor', message: 'Invalid cursor' }],
    });
  }
  return Number(parsed.data);
}

export type AuditPage = z.infer<typeof auditPageSchema>;

/**
 * Entries of the workspace, newest first, filtered and paged by cursor (`auditQuerySchema`).
 * `from` and `to` are business dates in the workspace's time zone, both inclusive.
 */
function tokenActorName(ownerName: string | null, tokenName: string): string {
  const via = `über API-Token „${tokenName}“`;
  return ownerName === null ? via : `${ownerName} ${via}`;
}

/**
 * What only an owner may read elsewhere (mailbox servers, the AI provider's address, webhook
 * targets, who was invited): the log shows everyone *that* such a thing changed, but the values
 * only to those who may manage the workspace.
 */
const DETAILS_FOR_MANAGERS_ONLY: ReadonlySet<string> = new Set([
  'mail_account',
  'inbound_mailbox',
  'ai_settings',
  'webhook',
  'api_token',
  'workspace_member',
  'workspace_invitation',
]);

export async function listAuditEntries(ctx: Ctx, rawQuery: unknown): Promise<AuditPage> {
  const parsed = auditQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Invalid audit query', {
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }
  const query = parsed.data;
  const log = schema.auditLog;
  const localDate = sql`(${log.occurredAt} at time zone (select ${schema.workspaces.timezone} from ${schema.workspaces} where ${schema.workspaces.id} = ${ctx.workspaceId}))::date`;

  const conditions: SQL[] = [eq(log.workspaceId, ctx.workspaceId)];
  if (query.entityType) conditions.push(eq(log.entityType, query.entityType));
  if (query.entityId) conditions.push(eq(log.entityId, query.entityId));
  if (query.actorId) conditions.push(eq(log.actorId, query.actorId));
  if (query.from) conditions.push(sql`${localDate} >= ${query.from}::date`);
  if (query.to) conditions.push(sql`${localDate} <= ${query.to}::date`);
  if (query.cursor) conditions.push(lt(log.seq, decodeCursor(query.cursor)));

  // A change made with an API token shows as "<user> über API-Token „<name>“".
  const tokenOwner = alias(schema.users, 'token_owner');
  const rows = await ctx.db
    .select({
      entry: log,
      userName: schema.users.name,
      tokenName: schema.apiTokens.name,
      tokenOwnerName: tokenOwner.name,
    })
    .from(log)
    .leftJoin(schema.users, and(eq(log.actorKind, 'user'), eq(schema.users.id, log.actorId)))
    .leftJoin(
      schema.apiTokens,
      and(eq(log.actorKind, 'api_token'), eq(schema.apiTokens.id, log.actorId)),
    )
    .leftJoin(tokenOwner, eq(tokenOwner.id, schema.apiTokens.userId))
    .where(and(...conditions))
    .orderBy(desc(log.seq))
    .limit(query.limit + 1);

  const page = rows.slice(0, query.limit);
  const mayManage = ctx.can('manage');
  const items: AuditEntry[] = page.map(({ entry, userName, tokenName, tokenOwnerName }) => ({
    id: entry.id,
    seq: entry.seq,
    occurredAt: entry.occurredAt.toISOString(),
    actor: {
      kind: entry.actorKind satisfies ActorKind,
      ...(entry.actorId === null ? {} : { id: entry.actorId }),
      name:
        userName ??
        (tokenName === null ? null : tokenActorName(tokenOwnerName, tokenName)) ??
        entry.actorLabel ??
        entry.actorKind,
    },
    action: entry.action,
    entity: { type: entry.entityType, id: entry.entityId },
    summary: entry.summary,
    ...(isDiff(entry.diff) && (mayManage || !DETAILS_FOR_MANAGERS_ONLY.has(entry.entityType))
      ? { diff: entry.diff }
      : {}),
  }));
  const last = page.at(-1);
  return auditPageSchema.parse({
    items,
    ...(rows.length > query.limit && last ? { nextCursor: encodeCursor(last.entry.seq) } : {}),
  });
}

const diffSchema = z.record(z.string(), z.object({ from: z.unknown(), to: z.unknown() }));

function isDiff(value: unknown): value is z.infer<typeof diffSchema> {
  return value !== null && diffSchema.safeParse(value).success;
}
