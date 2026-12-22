// After a completed sign-in (password + second factor): record it and, when the device is new,
// tell the account holder by mail (docs/security.md §2: a sign-in from an
// unknown device). A device counts as known when an earlier sign-in of the same account came with the
// same user agent within the retention period of security events. The very first sign-in of an
// account sends nothing.
//
// After a wrong second factor whose password was right: record it against the account and tell
// the account holder (docs/security.md §2: a series of failed
// sign-ins) – at most one mail per NOTICE_INTERVAL_MS, however many codes are guessed.
import { schema } from '@billjack/db';
import { and, eq, gt, sql } from 'drizzle-orm';
import { enqueueSystemMail } from '../mailer/mail-job.ts';
import { newDeviceMail, secondFactorFailedMail } from '../mailer/templates.ts';
import type { KernelRuntime } from '../runtime.ts';
import { recordSecurityEvent, type RequestOrigin } from '../security-events/security-events.ts';

export async function recordSignIn(
  runtime: KernelRuntime,
  origin: RequestOrigin,
  userId: string,
  method: 'totp' | 'recovery_code',
): Promise<void> {
  const events = schema.securityEvents;
  const now = runtime.now();
  await runtime.db.transaction(async (tx) => {
    const earlier = await tx
      .select({ userAgent: events.userAgent })
      .from(events)
      .where(and(eq(events.userId, userId), eq(events.kind, 'auth.signed_in')));
    const userAgent = origin.userAgent?.slice(0, 300) ?? null;
    const knownDevice = earlier.some((event) => event.userAgent === userAgent);
    if (earlier.length > 0 && !knownDevice) {
      const [user] = await tx
        .select({ email: schema.users.email })
        .from(schema.users)
        .where(eq(schema.users.id, userId))
        .limit(1);
      if (user) {
        await enqueueSystemMail(
          runtime,
          tx,
          origin.requestId,
          newDeviceMail({
            to: user.email,
            signedInAt: now,
            userAgent: origin.userAgent,
            ipAddress: origin.ipAddress,
          }),
        );
      }
    }
    await recordSecurityEvent(tx, origin, now, {
      kind: 'auth.signed_in',
      userId,
      details: { method, newDevice: earlier.length > 0 && !knownDevice },
    });
  });
}

/** At most one "password right, code wrong" mail per account within this time. */
export const SECOND_FACTOR_NOTICE_INTERVAL_MS = 24 * 60 * 60 * 1000;

export async function recordSecondFactorFailure(
  runtime: KernelRuntime,
  origin: RequestOrigin,
  userId: string | null,
  details: { method: 'totp' | 'recovery_code'; reason: string },
): Promise<void> {
  const events = schema.securityEvents;
  const now = runtime.now();
  if (userId === null) {
    // No valid challenge: nobody proved the password, there is nobody to tell.
    await recordSecurityEvent(runtime.db, origin, now, {
      kind: 'auth.two_factor_failed',
      details,
    });
    return;
  }
  await runtime.db.transaction(async (tx) => {
    // One request at a time per account decides whether to mail.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`2fa-notice:${userId}`}, 0))`,
    );
    const [notified] = await tx
      .select({ id: events.id })
      .from(events)
      .where(
        and(
          eq(events.userId, userId),
          eq(events.kind, 'auth.two_factor_failed'),
          gt(events.occurredAt, new Date(now.getTime() - SECOND_FACTOR_NOTICE_INTERVAL_MS)),
          sql`${events.details} ->> 'ownerNotified' = 'true'`,
        ),
      )
      .limit(1);
    let ownerNotified = false;
    if (!notified) {
      const [user] = await tx
        .select({ email: schema.users.email })
        .from(schema.users)
        .where(eq(schema.users.id, userId))
        .limit(1);
      if (user) {
        await enqueueSystemMail(
          runtime,
          tx,
          origin.requestId,
          secondFactorFailedMail({ to: user.email, attemptedAt: now }),
        );
        ownerNotified = true;
      }
    }
    await recordSecurityEvent(tx, origin, now, {
      kind: 'auth.two_factor_failed',
      userId,
      details: { ...details, ownerNotified },
    });
  });
}
