// Signing in with an API token (docs/security.md §10). A token is found by
// the hash of what the caller presents – in the system scope, because its workspace is not known
// yet – and is good only while it is not revoked, not expired, its user is not disabled, the user
// is still a member of the token's workspace and that workspace is not locked. The role is read
// on every request: a token never has more than its user has today.
import { tokenScopeSchema, type TokenScope } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import type { TokenPrincipal } from '../../contract.ts';
import { runAsSystem } from '../../ctx/unit-of-work.ts';
import { loadMembership } from '../../ctx/workspace-info.ts';
import type { KernelRuntime } from '../../runtime.ts';
import { hashApiToken, isApiTokenFormat, sameHash } from './token-format.ts';

/** "Last used" is written at most once per minute and token, not on every request. */
export const LAST_USED_RESOLUTION_MS = 60_000;

/** The checked token, or `null` – the caller answers 401 without saying why. */
export async function resolveApiToken(
  runtime: KernelRuntime,
  presented: string,
): Promise<TokenPrincipal | null> {
  if (!isApiTokenFormat(presented)) return null;
  const hash = hashApiToken(presented);
  const now = runtime.now();

  const found = await runAsSystem(runtime, 'kernel.api_token', async ({ db }) => {
    const [row] = await db
      .select({
        id: schema.apiTokens.id,
        workspaceId: schema.apiTokens.workspaceId,
        userId: schema.apiTokens.userId,
        tokenHash: schema.apiTokens.tokenHash,
        scopes: schema.apiTokens.scopes,
        expiresAt: schema.apiTokens.expiresAt,
        revokedAt: schema.apiTokens.revokedAt,
        lastUsedAt: schema.apiTokens.lastUsedAt,
      })
      .from(schema.apiTokens)
      .where(eq(schema.apiTokens.tokenHash, hash))
      .limit(1);
    if (!row || !sameHash(row.tokenHash, hash)) return null;
    if (row.revokedAt !== null || row.expiresAt.getTime() <= now.getTime()) return null;

    const [user] = await db
      .select({ disabledAt: schema.users.disabledAt })
      .from(schema.users)
      .where(eq(schema.users.id, row.userId))
      .limit(1);
    if (!user || user.disabledAt !== null) return null;
    const membership = await loadMembership(db, row.workspaceId, row.userId);
    if (!membership || membership.disabled) return null;

    if (
      row.lastUsedAt === null ||
      now.getTime() - row.lastUsedAt.getTime() >= LAST_USED_RESOLUTION_MS
    ) {
      await db
        .update(schema.apiTokens)
        .set({ lastUsedAt: now })
        .where(eq(schema.apiTokens.id, row.id));
    }
    return { token: row, membership };
  });
  if (!found) return null;
  const { token, membership } = found;

  const scopes: TokenScope[] = [];
  for (const value of token.scopes) {
    const scope = tokenScopeSchema.safeParse(value);
    if (scope.success) scopes.push(scope.data);
  }
  return {
    tokenId: token.id,
    userId: token.userId,
    workspaceId: membership.id,
    scopes,
    role: membership.role,
    timezone: membership.timezone,
  };
}
