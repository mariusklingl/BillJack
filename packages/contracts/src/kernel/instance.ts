import { z } from 'zod';
import { idSchema, instantSchema } from '../common.ts';
import { invitationSchema } from './workspaces.ts';

// Instance administration (docs/security.md §4): workspaces and users of the instance,
// without any business data.

export const instanceWorkspaceSchema = z.object({
  id: idSchema,
  name: z.string(),
  memberCount: z.number().int().min(0),
  createdAt: instantSchema,
  disabledAt: instantSchema.optional(),
});

export const instanceUserSchema = z.object({
  id: idSchema,
  name: z.string(),
  email: z.email(),
  isInstanceAdmin: z.boolean(),
  twoFactorEnabled: z.boolean(),
  workspaceCount: z.number().int().min(0),
  createdAt: instantSchema,
  disabledAt: instantSchema.optional(),
});

/** `GET /api/v1/instance` */
export const instanceOverviewResponseSchema = z.object({
  version: z.string(),
  workspaces: z.array(instanceWorkspaceSchema),
  users: z.array(instanceUserSchema),
});

/** `POST /api/v1/instance/workspaces` – creates a workspace and invites its first owner. */
export const createWorkspaceRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
  ownerEmail: z.email().max(254),
});

/**
 * Answer of `POST /api/v1/instance/workspaces`. The link for the first owner is returned once,
 * like the link of an invitation; it is never stored or shown again.
 */
export const createWorkspaceResponseSchema = z.object({
  workspace: instanceWorkspaceSchema,
  invitation: invitationSchema,
  acceptUrl: z.url(),
});

/** `POST /api/v1/instance/users/:id/disable` and `…/workspaces/:id/disable` */
export const setDisabledRequestSchema = z.object({ disabled: z.boolean() });
