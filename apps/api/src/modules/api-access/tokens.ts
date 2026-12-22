// API tokens of a workspace (PLT-11): create, list, revoke. Only people manage tokens (the
// routes refuse tokens). A token is bound to its user and this workspace and never gets more than
// the user's role allows – checked here when it is created and by the kernel on every request.
// The token itself is in the answer of the creation and nowhere else; BillJack keeps its hash.
import {
  apiAccessEvents,
  apiTokenSchema,
  MAX_API_TOKENS_PER_USER,
  scopesWithinRole,
  TOKEN_SCOPE_PERMISSIONS,
  type ApiToken,
  type ApiTokenListResponse,
  type ApiTokenStatus,
  type CreateApiTokenResponse,
  type TokenScope,
} from '@billjack/contracts';
import { uuidv7 } from '@billjack/db';
import { forbidden, issueApiToken, notFound, type Ctx } from '../../kernel/index.ts';
import { apiAccessError, scopeNotAllowed } from './errors.ts';
import * as repo from './repo.ts';

const DAY_MS = 86_400_000;

/** The person acting; token routes are for sessions only. */
function userOf(ctx: Ctx): string {
  if (ctx.actor.kind !== 'user') throw forbidden();
  return ctx.actor.userId;
}

function statusOf(row: repo.TokenRow, now: Date): ApiTokenStatus {
  if (row.revokedAt !== null) return 'revoked';
  return row.expiresAt.getTime() <= now.getTime() ? 'expired' : 'active';
}

function toApiToken(row: repo.TokenWithOwner, ctx: Ctx, userId: string): ApiToken {
  return apiTokenSchema.parse({
    id: row.id,
    name: row.name,
    prefix: row.tokenPrefix,
    scopes: row.scopes,
    status: statusOf(row, ctx.clock.now()),
    expiresAt: row.expiresAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    owner: { userId: row.userId, name: row.ownerName },
    isOwn: row.userId === userId,
  });
}

/** The own tokens; an owner of the workspace sees those of every member (to revoke them). */
export async function listTokens(ctx: Ctx): Promise<ApiTokenListResponse> {
  const userId = userOf(ctx);
  const rows = await repo.listTokens(ctx, ctx.can('manage') ? {} : { userId });
  return { items: rows.map((row) => toApiToken(row, ctx, userId)) };
}

export interface CreateTokenInput {
  readonly name: string;
  readonly scopes: readonly TokenScope[];
  readonly expiresInDays: number;
}

export async function createToken(
  ctx: Ctx,
  input: CreateTokenInput,
): Promise<CreateApiTokenResponse> {
  const userId = userOf(ctx);
  const scopes = [...new Set(input.scopes)];
  if (!scopesWithinRole(ctx.role, scopes)) {
    throw scopeNotAllowed({
      scopes: scopes.filter((scope) => !scopesWithinRole(ctx.role, [scope])),
    });
  }
  const now = ctx.clock.now();
  await repo.lockUserTokens(ctx, userId);
  if ((await repo.countActiveTokens(ctx, userId, now)) >= MAX_API_TOKENS_PER_USER) {
    throw apiAccessError(
      409,
      'API_TOKEN_LIMIT_REACHED',
      `At most ${String(MAX_API_TOKENS_PER_USER)} active tokens per person`,
    );
  }

  const issued = issueApiToken();
  const id = uuidv7(now.getTime());
  const expiresAt = new Date(now.getTime() + input.expiresInDays * DAY_MS);
  // Stable order in the table and the answer, whatever order the request used.
  const ordered = (Object.keys(TOKEN_SCOPE_PERMISSIONS) as TokenScope[]).filter((scope) =>
    scopes.includes(scope),
  );
  await repo.insertToken(ctx, {
    id,
    userId,
    name: input.name,
    tokenPrefix: issued.prefix,
    tokenHash: issued.hash,
    scopes: ordered,
    expiresAt,
    createdAt: now,
  });
  await ctx.emit(
    apiAccessEvents.ApiTokenCreated,
    { tokenId: id, userId, scopes: ordered, expiresAt: expiresAt.toISOString() },
    {
      entity: { type: 'api_token', id },
      summary: `API-Token „${input.name}“ angelegt (Rechte: ${ordered.join(', ')})`,
    },
  );
  const row = await repo.findToken(ctx, id);
  if (!row) throw notFound('API token');
  return { token: toApiToken(row, ctx, userId), secret: issued.token };
}

/** Revokes a token for good. The own token, or – as owner – any token of the workspace. */
export async function revokeToken(ctx: Ctx, id: string): Promise<ApiToken> {
  const userId = userOf(ctx);
  const row = await repo.findToken(ctx, id, { lock: true });
  // A token of someone else looks like no token at all, unless you may manage the workspace.
  if (!row || (row.userId !== userId && !ctx.can('manage'))) throw notFound('API token');
  if (row.revokedAt !== null) {
    throw apiAccessError(409, 'API_TOKEN_ALREADY_REVOKED', 'The token is already revoked');
  }
  await repo.revokeToken(ctx, id, userId, ctx.clock.now());
  await ctx.emit(
    apiAccessEvents.ApiTokenRevoked,
    { tokenId: id, userId: row.userId },
    { entity: { type: 'api_token', id }, summary: `API-Token „${row.name}“ widerrufen` },
  );
  const revoked = await repo.findToken(ctx, id);
  if (!revoked) throw notFound('API token');
  return toApiToken(revoked, ctx, userId);
}
