import { z } from 'zod';
import { idSchema } from '../common.ts';
import { workspaceRoleSchema } from '../kernel/roles.ts';
import { defineEvent } from './define.ts';

// Events of the kernel that belong to a workspace. Sign-ins and other instance-wide
// security events are not events of the outbox; they go to `security_events`.

export const WorkspaceCreated = defineEvent(
  'workspace.created',
  1,
  z.object({ workspaceId: idSchema }),
);

export const MemberInvited = defineEvent(
  'workspace.member_invited',
  1,
  z.object({ invitationId: idSchema, role: workspaceRoleSchema }),
);

export const InvitationRevoked = defineEvent(
  'workspace.invitation_revoked',
  1,
  z.object({ invitationId: idSchema }),
);

export const MemberJoined = defineEvent(
  'workspace.member_joined',
  1,
  z.object({ userId: idSchema, role: workspaceRoleSchema, invitationId: idSchema.optional() }),
);

export const MemberRoleChanged = defineEvent(
  'workspace.member_role_changed',
  1,
  z.object({ userId: idSchema, from: workspaceRoleSchema, to: workspaceRoleSchema }),
);

export const MemberRemoved = defineEvent(
  'workspace.member_removed',
  1,
  z.object({ userId: idSchema }),
);

export const FileStored = defineEvent(
  'file.stored',
  1,
  z.object({ fileId: idSchema, mime: z.string(), sizeBytes: z.number().int().min(0) }),
);

export const NumberSequenceChanged = defineEvent(
  'numbering.sequence_changed',
  1,
  z.object({ type: z.string(), nextValue: z.number().int().min(1), format: z.string() }),
);
