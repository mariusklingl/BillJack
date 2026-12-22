// Creating accounts. Registration is closed (docs/security.md §2): accounts come only from
// the first-start setup and from accepted invitations. The rows are those better-auth reads –
// a user plus a credential account holding the Argon2id hash.
import { schema, uuidv7, type DbOrTx } from '@billjack/db';
import { and, eq, sql } from 'drizzle-orm';

/**
 * For administrative changes to sessions (workspace removed or locked): keeps `updated_at`, which
 * measures the person's own activity for the idle timeout – the column's automatic "now" would
 * otherwise count an admin's action as activity of the session.
 */
export const keepSessionActivity = sql`${schema.sessions.updatedAt}`;

/** The better-auth provider of e-mail + password accounts. */
export const CREDENTIAL_PROVIDER = 'credential';

/** Initials for the avatar: first letters of the first two words of the name. */
export function initialsOf(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join('');
}

export interface NewAccount {
  readonly name: string;
  readonly email: string;
  readonly passwordHash: string;
  readonly isInstanceAdmin: boolean;
}

/** Inserts user and credential account; returns the user ID. The caller owns the transaction. */
export async function createAccount(db: DbOrTx, account: NewAccount, now: Date): Promise<string> {
  const userId = uuidv7(now.getTime());
  await db.insert(schema.users).values({
    id: userId,
    name: account.name.trim(),
    email: account.email.trim().toLowerCase(),
    initials: initialsOf(account.name),
    isInstanceAdmin: account.isInstanceAdmin,
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(schema.accounts).values({
    userId,
    accountId: userId,
    providerId: CREDENTIAL_PROVIDER,
    password: account.passwordHash,
    createdAt: now,
    updatedAt: now,
  });
  return userId;
}

/** True when an account with this address exists (case-insensitive). */
export async function accountExists(db: DbOrTx, email: string): Promise<boolean> {
  const rows = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(sql`lower(${schema.users.email}) = ${email.trim().toLowerCase()}`)
    .limit(1);
  return rows.length > 0;
}

/** The stored password hash of a user, for re-authentication. */
export async function passwordHashOf(db: DbOrTx, userId: string): Promise<string | null> {
  const [account] = await db
    .select({ password: schema.accounts.password })
    .from(schema.accounts)
    .where(
      and(eq(schema.accounts.userId, userId), eq(schema.accounts.providerId, CREDENTIAL_PROVIDER)),
    )
    .limit(1);
  return account?.password ?? null;
}
