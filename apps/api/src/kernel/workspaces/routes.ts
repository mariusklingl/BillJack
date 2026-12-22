// Routes of workspace administration (`/workspace`), the invited person's side
// (`/invitations`) and the audit log of the workspace (`/audit`).
import {
  acceptInvitationRequestSchema,
  auditPageSchema,
  auditVerifyResponseSchema,
  changeMemberRoleRequestSchema,
  idSchema,
  invitationPreviewResponseSchema,
  inviteMemberRequestSchema,
  inviteMemberResponseSchema,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { listAuditEntries, verifyChain } from '../audit/audit-log.ts';
import { authHeaders, forwardCookies, type Identity } from '../auth/identity.ts';
import { originOf, withOrigin } from '../auth/request-origin.ts';
import { authStepResponseSchema } from '@billjack/contracts';
import { buildSessionResponse } from '../auth/session-routes.ts';
import type { AppEnv } from '../contract.ts';
import { access } from '../http/access.ts';
import { kernelOf, type RateLimitRule } from '../http/kernel-binding.ts';
import { enforceRateLimit } from '../http/rate-limit.ts';
import { validate } from '../http/validate.ts';
import { acceptWithNewAccount, joinWithAccount, previewInvitation } from './invitations.ts';
import {
  changeMemberRole,
  inviteMember,
  listMembers,
  removeMember,
  revokeInvitation,
} from './members.ts';

/** Looking at invitation links is limited hard per client address (guessing is pointless anyway). */
export const INVITATION_RATE_LIMIT: RateLimitRule = { limit: 20, windowSeconds: 10 * 60 };

const tokenParam = z.object({ token: z.string().min(1).max(100) });
const userParam = z.object({ userId: idSchema });
const idParam = z.object({ id: idSchema });

async function limitInvitations(c: Context<AppEnv>): Promise<void> {
  const kernel = kernelOf(c);
  await enforceRateLimit(
    kernel.rateLimiter,
    `invitation:${kernel.clientIp(c)}`,
    INVITATION_RATE_LIMIT,
  );
}

export function createWorkspaceRoutes(identity: Identity) {
  return new Hono<AppEnv>()
    .get('/members', access({ kind: 'workspace', permission: 'manage' }), async (c) =>
      c.json(await listMembers(c.get('ctx'))),
    )
    .post(
      '/invitations',
      // The answer carries the invitation link with its token: shown once, never stored.
      access({ kind: 'workspace', permission: 'manage', reauth: true, secretResponse: true }),
      validate('json', inviteMemberRequestSchema),
      async (c) => {
        const created = await inviteMember(
          c.get('ctx'),
          identity.publicOrigin,
          c.req.valid('json'),
        );
        return c.json(inviteMemberResponseSchema.parse(created), 201);
      },
    )
    .delete(
      '/invitations/:id',
      access({ kind: 'workspace', permission: 'manage', reauth: true }),
      validate('param', idParam),
      async (c) => {
        await revokeInvitation(c.get('ctx'), c.req.valid('param').id);
        return c.body(null, 204);
      },
    )
    .patch(
      '/members/:userId',
      access({ kind: 'workspace', permission: 'manage', reauth: true }),
      validate('param', userParam),
      validate('json', changeMemberRoleRequestSchema),
      async (c) =>
        c.json(
          await changeMemberRole(
            c.get('ctx'),
            c.req.valid('param').userId,
            c.req.valid('json').role,
          ),
        ),
    )
    .delete(
      '/members/:userId',
      access({ kind: 'workspace', permission: 'manage', reauth: true }),
      validate('param', userParam),
      async (c) => {
        await removeMember(c.get('ctx'), c.req.valid('param').userId);
        return c.body(null, 204);
      },
    );
}

export function createInvitationRoutes(identity: Identity) {
  const { runtime } = identity;
  return new Hono<AppEnv>()
    .get('/:token', access({ kind: 'public' }), validate('param', tokenParam), async (c) => {
      await limitInvitations(c);
      const preview = await previewInvitation(runtime, c.req.valid('param').token);
      return c.json(invitationPreviewResponseSchema.parse(preview));
    })
    .post(
      '/:token/accept',
      access({ kind: 'public' }),
      validate('param', tokenParam),
      validate('json', acceptInvitationRequestSchema),
      async (c) => {
        await limitInvitations(c);
        const input = c.req.valid('json');
        await identity.passwords.assertAcceptable(input.password);
        const origin = originOf(c);
        const accepted = await acceptWithNewAccount(
          runtime,
          origin,
          c.req.valid('param').token,
          input,
        );
        // Signed in at once; the session can only set up the second factor next.
        const result = await withOrigin(origin, () =>
          identity.auth.api.signInEmail({
            body: { email: accepted.email, password: input.password, rememberMe: true },
            headers: authHeaders(c, identity, []),
            returnHeaders: true,
          }),
        );
        forwardCookies(c, result.headers);
        return c.json(authStepResponseSchema.parse({ next: 'two_factor_setup' }), 201);
      },
    )
    .post('/:token/join', access({ kind: 'session' }), validate('param', tokenParam), async (c) => {
      await limitInvitations(c);
      const session = c.get('session');
      const joined = await joinWithAccount(
        runtime,
        originOf(c),
        c.req.valid('param').token,
        session.userId,
      );
      await runtime.db
        .update(schema.sessions)
        .set({ activeWorkspaceId: joined.workspaceId, updatedAt: runtime.now() })
        .where(eq(schema.sessions.id, session.sessionId));
      return c.json(await buildSessionResponse(runtime.db, session.userId, joined.workspaceId));
    });
}

export function createAuditRoutes() {
  return new Hono<AppEnv>()
    .get('/', access({ kind: 'workspace', permission: 'read' }), async (c) =>
      c.json(auditPageSchema.parse(await listAuditEntries(c.get('ctx'), c.req.query()))),
    )
    .post('/verify', access({ kind: 'workspace', permission: 'manage' }), async (c) =>
      c.json(auditVerifyResponseSchema.parse(await verifyChain(c.get('ctx')))),
    );
}
