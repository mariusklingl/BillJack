// Identity: workspaces, users, sessions, memberships, invitations.
//
// These tables are NOT workspace-scoped by row-level security: signing in, listing a user's
// workspaces and accepting an invitation happen before a workspace is known. Only the kernel
// (apps/api/src/kernel/auth, …/workspaces, …/instance) reads or writes them. Domain modules
// reference `users.id` / `workspaces.id` as foreign keys and never query these tables.
//
// `users`, `sessions`, `accounts`, `verifications` and `two_factors` are the tables of
// better-auth (Drizzle adapter). Property names follow better-auth, column names are
// snake_case. Columns marked "BillJack" are ours.
import { WORKSPACE_ROLES } from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, instant, updatedAt } from './_shared.ts';

export const workspaces = pgTable('workspaces', {
  id: id(),
  name: text('name').notNull(),
  /** IANA time zone; business dates ("today", due dates) are computed in it. */
  timezone: text('timezone').notNull().default('Europe/Berlin'),
  /** Set by the instance administration to lock a workspace. */
  disabledAt: instant('disabled_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const users = pgTable(
  'users',
  {
    id: id(),
    name: text('name').notNull(),
    /** Stored lower-case; unique regardless of case. */
    email: text('email').notNull(),
    emailVerified: boolean('email_verified').notNull().default(false),
    image: text('image'),
    twoFactorEnabled: boolean('two_factor_enabled').notNull().default(false),
    /** BillJack: one or two letters shown in the avatar. */
    initials: text('initials').notNull().default(''),
    /** BillJack: interface language. */
    locale: text('locale').notNull().default('de-DE'),
    /** BillJack: may manage workspaces and users of the instance – no access to their data. */
    isInstanceAdmin: boolean('is_instance_admin').notNull().default(false),
    /** BillJack: a disabled user cannot sign in; existing sessions are revoked. */
    disabledAt: instant('disabled_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('users_email_unique').on(sql`lower(${t.email})`)],
);

export const sessions = pgTable(
  'sessions',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    token: text('token').notNull(),
    expiresAt: instant('expires_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    /**
     * BillJack: the workspace this session works in. Changed only by the kernel after it
     * checked the membership (docs/security.md §4) – never taken from a client header.
     */
    activeWorkspaceId: uuid('active_workspace_id').references(() => workspaces.id, {
      onDelete: 'set null',
    }),
    /**
     * BillJack: when password AND second factor were last confirmed in this session (sign-in
     * with the second factor, enrolment, re-authentication). NULL = the second factor is still
     * missing: such a session may only finish signing in (docs/security.md §3).
     */
    authenticatedAt: instant('authenticated_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sessions_token_unique').on(t.token),
    index('sessions_user_idx').on(t.userId),
  ],
);

export const accounts = pgTable(
  'accounts',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    /** Password hash (Argon2id) of the credential account. Never selected outside the kernel. */
    password: text('password'),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: instant('access_token_expires_at'),
    refreshTokenExpiresAt: instant('refresh_token_expires_at'),
    scope: text('scope'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('accounts_user_idx').on(t.userId),
    uniqueIndex('accounts_provider_account_unique').on(t.providerId, t.accountId),
  ],
);

export const verifications = pgTable(
  'verifications',
  {
    id: id(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: instant('expires_at').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('verifications_identifier_idx').on(t.identifier)],
);

export const twoFactors = pgTable(
  'two_factors',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** TOTP secret, encrypted by better-auth. */
    secret: text('secret').notNull(),
    /** Recovery codes, encrypted/hashed by better-auth; shown to the user exactly once. */
    backupCodes: text('backup_codes').notNull(),
    /** False until the first code from the authenticator app was confirmed (enrolment). */
    verified: boolean('verified').notNull().default(true),
    /** Consecutive failed codes; better-auth locks the second factor when it reaches its limit. */
    failedVerificationCount: integer('failed_verification_count').notNull().default(0),
    lockedUntil: instant('locked_until'),
  },
  (t) => [index('two_factors_user_idx').on(t.userId)],
);

export const workspaceMembers = pgTable(
  'workspace_members',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role', { enum: WORKSPACE_ROLES }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.userId] }),
    index('workspace_members_user_idx').on(t.userId),
    check('workspace_members_role_check', sql`${t.role} in ('owner', 'member', 'readonly')`),
  ],
);

export const workspaceInvitations = pgTable(
  'workspace_invitations',
  {
    id: id(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    /** Lower-case; the invitation can only be accepted for this address. */
    email: text('email').notNull(),
    role: text('role', { enum: WORKSPACE_ROLES }).notNull(),
    /** SHA-256 of the random token in the link. The token itself is never stored. */
    tokenHash: text('token_hash').notNull(),
    expiresAt: instant('expires_at').notNull(),
    acceptedAt: instant('accepted_at'),
    revokedAt: instant('revoked_at'),
    invitedBy: uuid('invited_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('workspace_invitations_token_unique').on(t.tokenHash),
    index('workspace_invitations_workspace_idx').on(t.workspaceId, t.email),
    check('workspace_invitations_role_check', sql`${t.role} in ('owner', 'member', 'readonly')`),
  ],
);
