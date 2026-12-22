// The form of the mailbox: strings in the fields, the request of `PUT /delivery/account` on
// submit. The rules mirror the contract (packages/contracts/src/mail.ts) with German messages;
// the server checks again and decides whether a server may be reached at all.
import {
  mailAddressSchema,
  mailHostSchema,
  type MailAccount,
  type MailSecurity,
  type SaveMailAccountRequest,
} from '@billjack/contracts';
import { z } from 'zod';
import { mailText } from './mail.messages.ts';

const ONE_LINE = /[\p{Cc}\p{Zl}\p{Zp}]/u;

const required = (text = mailText('required')) =>
  z
    .string()
    .trim()
    .min(1, { error: () => text });

const oneLine = (max: number) =>
  required()
    .max(max)
    .refine((value) => !ONE_LINE.test(value), { error: () => mailText('invalidText') });

const host = required().refine((value) => mailHostSchema.safeParse(value).success, {
  error: () => mailText('invalidHost'),
});

const port = z
  .string()
  .trim()
  .refine((value) => /^\d{1,5}$/.test(value) && Number(value) >= 1 && Number(value) <= 65535, {
    error: () => mailText('invalidPort'),
  })
  .transform(Number);

const security = z.enum(['tls', 'starttls', 'none']);

/** Empty = keep the stored password (checked against `hasSecret` below). */
const password = z
  .string()
  .max(500)
  .refine((value) => !/[\r\n\0]/.test(value), { error: () => mailText('invalidText') });

export const mailFormSchema = z
  .object({
    fromName: oneLine(120),
    fromEmail: required().refine((value) => mailAddressSchema.safeParse(value).success, {
      error: () => mailText('invalidEmail'),
    }),
    bccSelf: z.boolean(),
    smtpHost: host,
    smtpPort: port,
    smtpSecurity: security,
    smtpUsername: oneLine(254),
    smtpPassword: password,
    imapEnabled: z.boolean(),
    imapHost: z.string(),
    imapPort: z.string(),
    imapSecurity: security,
    imapUsername: z.string(),
    imapPassword: password,
    imapSentFolder: z.string(),
    /** Set from the stored mailbox: an empty password field keeps it. */
    hasSmtpSecret: z.boolean(),
    hasImapSecret: z.boolean(),
  })
  .superRefine((value, ctx) => {
    if (value.smtpPassword === '' && !value.hasSmtpSecret) {
      ctx.addIssue({
        code: 'custom',
        path: ['smtpPassword'],
        message: mailText('passwordRequired'),
      });
    }
    if (!value.imapEnabled) return;
    const check = (path: string, schema: z.ZodType, input: string) => {
      const result = schema.safeParse(input);
      if (!result.success) {
        ctx.addIssue({
          code: 'custom',
          path: [path],
          message: result.error.issues[0]?.message ?? mailText('required'),
        });
      }
    };
    check('imapHost', host, value.imapHost);
    check('imapPort', port, value.imapPort);
    check('imapUsername', oneLine(254), value.imapUsername);
    check('imapSentFolder', oneLine(200), value.imapSentFolder);
    if (value.imapPassword === '' && !value.hasImapSecret) {
      ctx.addIssue({
        code: 'custom',
        path: ['imapPassword'],
        message: mailText('passwordRequired'),
      });
    }
  });

export type MailFormInput = z.input<typeof mailFormSchema>;
export type MailFormOutput = z.output<typeof mailFormSchema>;

/** Fields the server may name in `VALIDATION_FAILED`, by the path it uses. */
export const SERVER_FIELD: Record<string, keyof MailFormInput> = {
  fromName: 'fromName',
  fromEmail: 'fromEmail',
  'smtp.host': 'smtpHost',
  'smtp.port': 'smtpPort',
  'smtp.username': 'smtpUsername',
  'smtp.password': 'smtpPassword',
  'imap.host': 'imapHost',
  'imap.port': 'imapPort',
  'imap.username': 'imapUsername',
  'imap.password': 'imapPassword',
  'imap.sentFolder': 'imapSentFolder',
};

const DEFAULT_PORT: Record<MailSecurity, { smtp: string; imap: string }> = {
  tls: { smtp: '465', imap: '993' },
  starttls: { smtp: '587', imap: '143' },
  none: { smtp: '25', imap: '143' },
};

/** The port that usually goes with an encryption (filled in when it changes). */
export function defaultPort(server: 'smtp' | 'imap', mode: MailSecurity): string {
  return DEFAULT_PORT[mode][server];
}

export function mailFormDefaults(account: MailAccount | null): MailFormInput {
  return {
    fromName: account?.fromName ?? '',
    fromEmail: account?.fromEmail ?? '',
    bccSelf: account?.bccSelf ?? false,
    smtpHost: account?.smtp.host ?? '',
    smtpPort: String(account?.smtp.port ?? 465),
    smtpSecurity: account?.smtp.security ?? 'tls',
    smtpUsername: account?.smtp.username ?? '',
    smtpPassword: '',
    imapEnabled: account?.imap !== null && account !== null,
    imapHost: account?.imap?.host ?? '',
    imapPort: String(account?.imap?.port ?? 993),
    imapSecurity: account?.imap?.security ?? 'tls',
    imapUsername: account?.imap?.username ?? '',
    imapPassword: '',
    imapSentFolder: account?.imap?.sentFolder ?? 'Sent',
    hasSmtpSecret: account?.hasSmtpSecret ?? false,
    hasImapSecret: account?.hasImapSecret ?? false,
  };
}

export function mailRequest(values: MailFormOutput): SaveMailAccountRequest {
  return {
    fromName: values.fromName,
    fromEmail: values.fromEmail.toLowerCase(),
    bccSelf: values.bccSelf,
    smtp: {
      host: values.smtpHost,
      port: values.smtpPort,
      security: values.smtpSecurity,
      username: values.smtpUsername,
      password: values.smtpPassword === '' ? null : values.smtpPassword,
    },
    imap: values.imapEnabled
      ? {
          host: values.imapHost.trim(),
          port: Number(values.imapPort),
          security: values.imapSecurity,
          username: values.imapUsername.trim(),
          password: values.imapPassword === '' ? null : values.imapPassword,
          sentFolder: values.imapSentFolder.trim(),
        }
      : null,
  };
}
