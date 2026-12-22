// Security events of the instance (docs/security.md §2, §3): sign-ins, failed attempts,
// sign-outs, second-factor and password changes, workspace switches and instance administration.
// They are not workspace events (no outbox, no audit chain): they happen before a workspace is
// known or concern the whole instance. Append-only for the app role; a retention job removes
// rows after RETENTION_DAYS.
//
// Never recorded: the attempted password, codes, tokens – and never the e-mail address someone
// typed for an account that does not exist.
import { schema, type DbOrTx } from '@billjack/db';

export const SECURITY_EVENT_KINDS = [
  'auth.signed_in',
  'auth.failed',
  'auth.two_factor_failed',
  'auth.signed_out',
  'auth.sessions_revoked',
  'auth.reauthenticated',
  'auth.reauthentication_failed',
  'auth.two_factor_enabled',
  'auth.recovery_codes_renewed',
  'auth.recovery_code_used',
  'auth.password_changed',
  'auth.password_reset_requested',
  'auth.password_reset',
  'setup.completed',
  'invitation.accepted',
  'workspace.switched',
  'instance.workspace_created',
  'instance.workspace_disabled',
  'instance.workspace_enabled',
  'instance.user_disabled',
  'instance.user_enabled',
] as const;

export type SecurityEventKind = (typeof SECURITY_EVENT_KINDS)[number];

/** How long security events are kept. */
export const SECURITY_EVENT_RETENTION_DAYS = 180;

/** Where a security event came from – taken from the request by the route. */
export interface RequestOrigin {
  readonly requestId: string;
  readonly ipAddress: string;
  readonly userAgent: string | undefined;
}

export interface SecurityEventInput {
  readonly kind: SecurityEventKind;
  readonly userId?: string | null;
  readonly workspaceId?: string | null;
  /** Facts without secrets, e.g. `{ reason: 'invalid_credentials' }` or `{ targetUserId }`. */
  readonly details?: Readonly<Record<string, string | number | boolean | null>>;
}

const MAX_USER_AGENT = 300;

export async function recordSecurityEvent(
  db: DbOrTx,
  origin: RequestOrigin,
  occurredAt: Date,
  event: SecurityEventInput,
): Promise<void> {
  await db.insert(schema.securityEvents).values({
    occurredAt,
    kind: event.kind,
    userId: event.userId ?? null,
    workspaceId: event.workspaceId ?? null,
    ipAddress: origin.ipAddress,
    userAgent: origin.userAgent?.slice(0, MAX_USER_AGENT) ?? null,
    requestId: origin.requestId,
    details: event.details ?? null,
  });
}
