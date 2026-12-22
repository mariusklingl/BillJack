import { z } from 'zod';
import { idSchema, instantSchema } from '../common.ts';
import { workspaceRoleSchema } from './roles.ts';

export const workspaceSummarySchema = z.object({
  id: idSchema,
  name: z.string(),
  role: workspaceRoleSchema,
});
export type WorkspaceSummary = z.infer<typeof workspaceSummarySchema>;

/** `GET /api/v1/session` – who is signed in and where. */
export const sessionResponseSchema = z.object({
  user: z.object({
    id: idSchema,
    name: z.string(),
    email: z.email(),
    initials: z.string(),
    locale: z.string(),
    isInstanceAdmin: z.boolean(),
    twoFactorEnabled: z.boolean(),
  }),
  /** Absent only for an instance admin without any membership. */
  activeWorkspace: workspaceSummarySchema.optional(),
  workspaces: z.array(workspaceSummarySchema),
});
export type SessionResponse = z.infer<typeof sessionResponseSchema>;

/** `POST /api/v1/session/workspace` – switch the active workspace. */
export const switchWorkspaceRequestSchema = z.object({ workspaceId: idSchema });

/** `GET /api/v1/session/devices` – the user's sessions; the token is never returned. */
export const deviceSessionSchema = z.object({
  id: idSchema,
  current: z.boolean(),
  createdAt: instantSchema,
  lastSeenAt: instantSchema,
  userAgent: z.string().optional(),
  ipAddress: z.string().optional(),
});
export const deviceSessionsResponseSchema = z.object({ items: z.array(deviceSessionSchema) });

/** `POST /api/v1/setup` – first start only: creates the first user (instance admin) and workspace. */
export const setupRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.email().max(254),
  password: z.string().min(12).max(200),
  workspaceName: z.string().trim().min(1).max(120),
});
export const setupStatusResponseSchema = z.object({ setupRequired: z.boolean() });
