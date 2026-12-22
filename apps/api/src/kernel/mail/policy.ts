// Which mail servers a workspace may connect to (docs/security.md §6).
// Read from the environment once, at start-up; `env.ts` reports problems and warnings.
//   MAIL_ALLOW_PRIVATE_HOSTS  true: private, loopback and link-local addresses (and, only there,
//                             any port and no encryption) – for a mail catcher in development and
//                             tests. Without effect in production.
//   MAIL_EXTRA_PORTS          further ports besides 465, 587 and 993, comma-separated.
import { MAIL_DEFAULT_PORTS } from '@billjack/contracts';
import { z } from 'zod';

export interface MailPolicy {
  /** Private targets allowed – never in production. */
  readonly allowPrivateHosts: boolean;
  /** Ports allowed towards public servers. */
  readonly allowedPorts: readonly number[];
}

/** The safe default: public servers on the standard ports, always encrypted. */
export const STRICT_MAIL_POLICY: MailPolicy = {
  allowPrivateHosts: false,
  allowedPorts: [...MAIL_DEFAULT_PORTS],
};

const portList = z
  .string()
  .trim()
  .transform((value, ctx) => {
    if (value === '') return [];
    const ports = value.split(',').map((part) => Number(part.trim()));
    if (ports.some((port) => !Number.isInteger(port) || port < 1 || port > 65535)) {
      ctx.addIssue({
        code: 'custom',
        message: 'expected ports between 1 and 65535, comma-separated',
      });
      return z.NEVER;
    }
    return ports;
  });

const mailEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  MAIL_ALLOW_PRIVATE_HOSTS: z.enum(['true', 'false']).default('false'),
  MAIL_EXTRA_PORTS: portList.default([]),
});

export interface MailPolicyResult {
  readonly policy: MailPolicy;
  /** Problems with variable names only, never values. */
  readonly problems: readonly string[];
  readonly warnings: readonly string[];
}

/** The policy of this process. Unset or empty variables mean the strict default. */
export function mailPolicyFromEnv(source: NodeJS.ProcessEnv): MailPolicyResult {
  const cleaned = Object.fromEntries(
    ['NODE_ENV', 'MAIL_ALLOW_PRIVATE_HOSTS', 'MAIL_EXTRA_PORTS']
      .map((name) => [name, source[name]] as const)
      .filter(([, value]) => value !== undefined && value !== ''),
  );
  const parsed = mailEnvSchema.safeParse(cleaned);
  if (!parsed.success) {
    return {
      policy: STRICT_MAIL_POLICY,
      problems: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
      warnings: [],
    };
  }
  const env = parsed.data;
  const warnings: string[] = [];
  let allowPrivateHosts = env.MAIL_ALLOW_PRIVATE_HOSTS === 'true';
  if (allowPrivateHosts && env.NODE_ENV === 'production') {
    allowPrivateHosts = false;
    warnings.push(
      'MAIL_ALLOW_PRIVATE_HOSTS is ignored in production: private mail servers stay blocked',
    );
  }
  return {
    policy: {
      allowPrivateHosts,
      allowedPorts: [...new Set([...MAIL_DEFAULT_PORTS, ...env.MAIL_EXTRA_PORTS])],
    },
    problems: [],
    warnings,
  };
}
