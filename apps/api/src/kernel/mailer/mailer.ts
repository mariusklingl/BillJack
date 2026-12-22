// System mail (invitations, password reset, sign-in notices) – NOT the invoice dispatch of
// the delivery module, which sends from each workspace's own mailbox.
//
// `Mailer` is the port; drivers: SMTP (`smtp.ts`) and an in-memory driver for tests. Mails are
// plain text (a fixed-template HTML alternative is optional) and sent by a job, never inside a request (docs/architecture.md §11).
import { z } from 'zod';

/** One system mail. Recipient and subject are validated against header injection. */
export const systemMailSchema = z.object({
  to: z.email().max(254),
  subject: z
    .string()
    .min(1)
    .max(200)
    .regex(/^[^\r\n]*$/, 'no line breaks'),
  text: z.string().min(1).max(20_000),
  /**
   * Optional HTML alternative of `text` – built from a fixed template with every value escaped,
   * never with remote content.
   */
  html: z.string().min(1).max(60_000).optional(),
});

export type SystemMail = z.infer<typeof systemMailSchema>;

export interface Mailer {
  send(mail: SystemMail): Promise<void>;
}

export interface MemoryMailer extends Mailer {
  readonly sent: readonly SystemMail[];
  clear(): void;
}

/** Keeps every mail in memory – the test driver. */
export function createMemoryMailer(): MemoryMailer {
  const sent: SystemMail[] = [];
  return {
    sent,
    send: (mail) => {
      sent.push(systemMailSchema.parse(mail));
      return Promise.resolve();
    },
    clear: () => {
      sent.length = 0;
    },
  };
}

/** For processes that only enqueue mail (the API): sending there is a programming error. */
export const enqueueOnlyMailer: Mailer = {
  send: () => Promise.reject(new Error('This process does not send mail; the worker does')),
};
