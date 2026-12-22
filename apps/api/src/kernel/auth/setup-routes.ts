// First start (`/api/v1/setup`): creates the first user – the instance administration – and the
// first workspace with that user as owner, then signs in; the second factor is set up next.
//
// Open only while there is no user at all AND only with the value of `SETUP_TOKEN` (header
// `X-Setup-Token`). Without a configured token, with a wrong one, or once a user exists, the
// route does not exist (404) – an internet scanner learns nothing.
import { createHash, timingSafeEqual } from 'node:crypto';
import { kernelEvents, setupRequestSchema, setupStatusResponseSchema } from '@billjack/contracts';
import { schema, uuidv7, type DbOrTx } from '@billjack/db';
import { sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { clockFor, DEFAULT_TIME_ZONE } from '../clock.ts';
import type { AppEnv } from '../contract.ts';
import { runInWorkspace } from '../ctx/unit-of-work.ts';
import { notFound } from '../errors.ts';
import { access } from '../http/access.ts';
import { kernelOf, type RateLimitRule } from '../http/kernel-binding.ts';
import { enforceRateLimit } from '../http/rate-limit.ts';
import { validate } from '../http/validate.ts';
import { recordSecurityEvent } from '../security-events/security-events.ts';
import { createAccount } from './accounts.ts';
import { authHeaders, forwardCookies, type Identity } from './identity.ts';
import { hashPassword } from './passwords.ts';
import { originOf, withOrigin } from './request-origin.ts';
import { authStepResponseSchema, SETUP_TOKEN_HEADER } from '@billjack/contracts';

export const SETUP_RATE_LIMIT: RateLimitRule = { limit: 10, windowSeconds: 10 * 60 };

/** Serialises concurrent setup attempts (transaction-scoped advisory lock). */
const SETUP_LOCK = sql`select pg_advisory_xact_lock(hashtext('billjack.kernel.setup'))`;

async function hasUsers(db: DbOrTx): Promise<boolean> {
  const rows = await db.select({ id: schema.users.id }).from(schema.users).limit(1);
  return rows.length > 0;
}

function tokenMatches(configured: string | undefined, presented: string | undefined): boolean {
  if (!configured || !presented) return false;
  // Compare digests: equal length, constant time, no length oracle.
  const a = createHash('sha256').update(configured, 'utf8').digest();
  const b = createHash('sha256').update(presented, 'utf8').digest();
  return timingSafeEqual(a, b);
}

export function createSetupRoutes(identity: Identity) {
  const { runtime } = identity;

  async function limit(c: Context<AppEnv>): Promise<void> {
    const kernel = kernelOf(c);
    await enforceRateLimit(kernel.rateLimiter, `setup:${kernel.clientIp(c)}`, SETUP_RATE_LIMIT);
  }

  return new Hono<AppEnv>()
    .get('/', access({ kind: 'public' }), async (c) => {
      await limit(c);
      const open = identity.settings.setupToken !== undefined && !(await hasUsers(runtime.db));
      return c.json(setupStatusResponseSchema.parse({ setupRequired: open }));
    })
    .post(
      '/',
      access({ kind: 'public' }),
      async (c, next) => {
        // Checked before the body: without the right token the route does not exist.
        await limit(c);
        if (!tokenMatches(identity.settings.setupToken, c.req.header(SETUP_TOKEN_HEADER))) {
          throw notFound('Route');
        }
        await next();
      },
      validate('json', setupRequestSchema),
      async (c) => {
        const input = c.req.valid('json');
        await identity.passwords.assertAcceptable(input.password);
        const passwordHash = await hashPassword(input.password);
        const origin = originOf(c);
        const now = runtime.now();
        const workspaceId = uuidv7(now.getTime());
        const email = input.email.toLowerCase();

        const userId = await runInWorkspace(
          runtime,
          {
            workspaceId,
            // Nobody is signed in yet; the events are attributed to the user being created.
            actor: { kind: 'job', name: 'kernel.setup' },
            role: 'owner',
            requestId: origin.requestId,
            clock: clockFor(DEFAULT_TIME_ZONE, runtime.now),
          },
          async (ctx) => {
            await ctx.db.execute(SETUP_LOCK);
            if (await hasUsers(ctx.db)) throw notFound('Route');
            await ctx.db.insert(schema.workspaces).values({
              id: workspaceId,
              name: input.workspaceName,
              createdAt: now,
              updatedAt: now,
            });
            const id = await createAccount(
              ctx.db,
              { name: input.name, email, passwordHash, isInstanceAdmin: true },
              now,
            );
            await ctx.db
              .insert(schema.workspaceMembers)
              .values({ workspaceId, userId: id, role: 'owner', createdAt: now, updatedAt: now });
            await ctx.emit(
              kernelEvents.WorkspaceCreated,
              { workspaceId },
              {
                entity: { type: 'workspace', id: workspaceId },
                summary: `Arbeitsbereich „${input.workspaceName}“ eingerichtet`,
              },
            );
            await ctx.emit(
              kernelEvents.MemberJoined,
              { userId: id, role: 'owner' },
              { entity: { type: 'workspace_member', id }, summary: `${input.name} ist Inhaber` },
            );
            await recordSecurityEvent(ctx.db, origin, now, {
              kind: 'setup.completed',
              userId: id,
              workspaceId,
            });
            return id;
          },
        );

        // Sign in right away; the session can only set up the second factor (next step).
        const result = await withOrigin(origin, () =>
          identity.auth.api.signInEmail({
            body: { email, password: input.password, rememberMe: true },
            headers: authHeaders(c, identity, []),
            returnHeaders: true,
          }),
        );
        forwardCookies(c, result.headers);
        runtime.logger.info('instance set up', { userId, workspaceId });
        return c.json(authStepResponseSchema.parse({ next: 'two_factor_setup' }), 201);
      },
    );
}
