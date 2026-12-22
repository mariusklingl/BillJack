// System mail is sent by a job, so a slow or unreachable mail server never blocks a request and
// a failed delivery is retried and stays visible (docs/architecture.md §11).
//
// The job data lives in the queue table until the job is archived. Mails carry links with
// one-time tokens (invitation, password reset), so the whole mail is sealed with the secret
// keyring before it is enqueued – a database dump does not reveal a usable link.
import type { Tx } from '@billjack/db';
import { z } from 'zod';
import type { SystemJob } from '../contract.ts';
import type { SecretKeyring } from '../crypto/keyring.ts';
import { jobEnvelopeSchema } from '../jobs/envelope.ts';
import type { KernelRuntime } from '../runtime.ts';
import { systemMailSchema, type Mailer, type SystemMail } from './mailer.ts';

export const SYSTEM_MAIL_JOB = 'kernel.system_mail';

/** Key-ring scope of instance-wide secrets that belong to no workspace. */
const INSTANCE_SCOPE = '00000000-0000-0000-0000-000000000000';
const PURPOSE = 'kernel.system_mail';

const mailJobDataSchema = z.object({
  sealed: z.object({
    ciphertext: z.string().min(1).max(100_000),
    keyVersion: z.number().int().min(1),
  }),
});

type MailJobData = z.infer<typeof mailJobDataSchema>;

export function sealMail(keyring: SecretKeyring, mail: SystemMail): MailJobData {
  const parsed = systemMailSchema.parse(mail);
  return { sealed: keyring.seal(INSTANCE_SCOPE, PURPOSE, JSON.stringify(parsed)) };
}

export function openMail(keyring: SecretKeyring, data: MailJobData): SystemMail {
  return systemMailSchema.parse(JSON.parse(keyring.open(INSTANCE_SCOPE, PURPOSE, data.sealed)));
}

/** The job that delivers system mail; the worker binds it to its SMTP mailer. */
export function createSystemMailJob(deps: {
  readonly keyring: SecretKeyring;
  readonly mailer: Mailer;
}): SystemJob<MailJobData> {
  return {
    name: SYSTEM_MAIL_JOB,
    scope: 'system',
    schema: mailJobDataSchema,
    retryLimit: 8,
    handle: async (_ctx, data) => {
      await deps.mailer.send(openMail(deps.keyring, data));
    },
  };
}

/**
 * Enqueues a system mail in the given transaction: no commit, no mail. Kernel-internal – the
 * identity services run outside of workspace units and have no `Ctx.enqueue`.
 */
export async function enqueueSystemMail(
  runtime: KernelRuntime,
  tx: Tx,
  requestId: string,
  mail: SystemMail,
): Promise<void> {
  const envelope = jobEnvelopeSchema.parse({
    kind: 'run',
    requestId,
    data: sealMail(runtime.keyring, mail),
  });
  await runtime.jobs.send(tx, SYSTEM_MAIL_JOB, envelope);
}
