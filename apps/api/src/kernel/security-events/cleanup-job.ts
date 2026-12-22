// Daily cleanup of the identity tables (system job, kernel-internal – `SystemCtx` has no
// database, so the job reaches the runtime directly):
//   - security events older than SECURITY_EVENT_RETENTION_DAYS,
//   - invitations that expired or were revoked and never accepted,
//   - sessions past their idle timeout or absolute lifetime,
//   - expired better-auth verification values (reset tokens, sign-in challenges).
import { schema } from '@billjack/db';
import { and, isNull, lt, or } from 'drizzle-orm';
import { z } from 'zod';
import type { SystemJob } from '../contract.ts';
import type { KernelRuntime } from '../runtime.ts';
import { SECURITY_EVENT_RETENTION_DAYS } from './security-events.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface CleanupSettings {
  readonly sessionIdleMs: number;
  readonly sessionMaxAgeMs: number;
}

export async function cleanUpIdentity(
  runtime: KernelRuntime,
  settings: CleanupSettings,
): Promise<void> {
  const now = runtime.now().getTime();
  const db = runtime.db;
  await db
    .delete(schema.securityEvents)
    .where(
      lt(schema.securityEvents.occurredAt, new Date(now - SECURITY_EVENT_RETENTION_DAYS * DAY_MS)),
    );
  const invitations = schema.workspaceInvitations;
  await db
    .delete(invitations)
    .where(
      and(
        isNull(invitations.acceptedAt),
        or(lt(invitations.expiresAt, new Date(now)), lt(invitations.revokedAt, new Date(now))),
      ),
    );
  await db
    .delete(schema.sessions)
    .where(
      or(
        lt(schema.sessions.createdAt, new Date(now - settings.sessionMaxAgeMs)),
        lt(schema.sessions.updatedAt, new Date(now - settings.sessionIdleMs)),
      ),
    );
  // better-auth writes these expiries with the wall clock, so they are compared with it too.
  await db.delete(schema.verifications).where(lt(schema.verifications.expiresAt, new Date()));
}

export function createIdentityCleanupJob(deps: {
  readonly runtime: KernelRuntime;
  readonly settings: CleanupSettings;
}): SystemJob<Record<string, never>> {
  return {
    name: 'kernel.identity_cleanup',
    scope: 'system',
    schema: z.object({}).strict(),
    cron: '41 3 * * *',
    retryLimit: 2,
    handle: () => cleanUpIdentity(deps.runtime, deps.settings),
  };
}
