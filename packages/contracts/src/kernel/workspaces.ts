import { z } from 'zod';
import { idSchema, instantSchema } from '../common.ts';
import { workspaceRoleSchema } from './roles.ts';

export const memberSchema = z.object({
  userId: idSchema,
  name: z.string(),
  email: z.email(),
  initials: z.string(),
  role: workspaceRoleSchema,
  joinedAt: instantSchema,
  twoFactorEnabled: z.boolean(),
});
export type Member = z.infer<typeof memberSchema>;

export const invitationSchema = z.object({
  id: idSchema,
  email: z.email(),
  role: workspaceRoleSchema,
  invitedByName: z.string(),
  createdAt: instantSchema,
  expiresAt: instantSchema,
});
export type Invitation = z.infer<typeof invitationSchema>;

/** `GET /api/v1/workspace/members` */
export const membersResponseSchema = z.object({
  members: z.array(memberSchema),
  invitations: z.array(invitationSchema),
});

/** `POST /api/v1/workspace/invitations` */
export const inviteMemberRequestSchema = z.object({
  email: z.email().max(254),
  /**
   * Nobody is invited as owner: ownership is handed over to an existing member with
   * "change role" (screen SCR-78). Only the instance administration invites a first owner.
   */
  role: z.enum(['member', 'readonly']),
});

/**
 * The link is returned exactly once and never stored. Until mail delivery exists
 * the owner passes it on by hand.
 */
export const inviteMemberResponseSchema = z.object({
  invitation: invitationSchema,
  acceptUrl: z.url(),
});

/** `PATCH /api/v1/workspace/members/:userId` */
export const changeMemberRoleRequestSchema = z.object({ role: workspaceRoleSchema });

/** `GET /api/v1/invitations/:token` – public; reveals only what the invited person needs. */
export const invitationPreviewResponseSchema = z.object({
  workspaceName: z.string(),
  email: z.email(),
  role: workspaceRoleSchema,
  /** True when an account with this address exists: sign in instead of setting a password. */
  accountExists: z.boolean(),
});

/** `POST /api/v1/invitations/:token/accept` – for a new account. */
export const acceptInvitationRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
  password: z.string().min(12).max(200),
});

/** `PATCH /api/v1/workspace` */
export const updateWorkspaceRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
});
