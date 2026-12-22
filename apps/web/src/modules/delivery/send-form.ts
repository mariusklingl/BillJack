// The form of the send dialog: recipients as comma-separated text, subject and body as typed.
// On submit the text becomes the request of `POST /delivery/messages`, checked with the rules of
// the contract and German messages.
import {
  MAX_MAIL_RECIPIENTS,
  mailAddressSchema,
  type MailCompose,
  type MailEntity,
} from '@billjack/contracts';
import { z } from 'zod';
import type { SendBody } from './api.ts';
import { deliveryText } from './delivery.messages.ts';

/** `a@x.example, b@x.example` → the addresses, empty entries dropped. */
export function splitAddresses(text: string): string[] {
  return text
    .split(/[,;\s]+/)
    .map((part) => part.trim())
    .filter((part) => part !== '');
}

const addresses = z.string().transform((text, ctx) => {
  const result: string[] = [];
  for (const part of splitAddresses(text)) {
    const parsed = mailAddressSchema.safeParse(part);
    if (!parsed.success) {
      ctx.addIssue({
        code: 'custom',
        message: deliveryText('addressInvalid', { address: part.slice(0, 80) }),
      });
      return z.NEVER;
    }
    result.push(parsed.data);
  }
  return result;
});

export const sendFormSchema = z
  .object({
    to: addresses.refine((list) => list.length > 0, {
      error: () => deliveryText('toRequired'),
    }),
    cc: addresses,
    bcc: addresses,
    subject: z
      .string()
      .trim()
      .min(1, { error: () => deliveryText('subjectRequired') })
      .max(200),
    body: z.string().max(20_000),
  })
  .superRefine((value, ctx) => {
    const all = [...value.to, ...value.cc, ...value.bcc];
    if (all.length > MAX_MAIL_RECIPIENTS) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: deliveryText('tooMany', { max: MAX_MAIL_RECIPIENTS }),
      });
    } else if (new Set(all).size !== all.length) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: deliveryText('addressTwice') });
    }
  });

export type SendFormInput = z.input<typeof sendFormSchema>;
export type SendFormOutput = z.output<typeof sendFormSchema>;

/** Fields the server may name in `VALIDATION_FAILED`. */
export const SEND_FIELDS = ['to', 'cc', 'bcc', 'subject', 'body'] as const;

export function sendFormDefaults(compose: MailCompose): SendFormInput {
  return {
    to: compose.to.join(', '),
    cc: compose.cc.join(', '),
    bcc: compose.bcc.join(', '),
    subject: compose.subject,
    body: compose.body,
  };
}

export function sendRequest(entity: MailEntity, values: SendFormOutput): SendBody {
  return { entity, ...values };
}
