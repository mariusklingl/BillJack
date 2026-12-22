import path from 'node:path';
import { z } from 'zod';
import type { IdentitySettings } from './kernel/auth/identity.ts';
import { decodeMasterKey } from './kernel/crypto/keyring.ts';
import { aiPolicyFromEnv, type AiPolicy } from './kernel/ai/policy.ts';
import { mailPolicyFromEnv, type MailPolicy } from './kernel/mail/policy.ts';
import { isLoopbackHost, type SmtpSettings } from './kernel/mailer/smtp.ts';

// Runtime configuration from environment variables. Secrets are validated but never logged.
// The instance (domain, backup target, …) is configured here only – nothing instance-specific
// lives in the code (docs/security.md §9).
/** Unset and empty are the same: `SETUP_TOKEN=` in a file means "no token". */
const optionalText = (schema: z.ZodString) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

const envSchema = z.object({
  /** Safe by default: unset or empty means production (see loadEnv). */
  NODE_ENV: z.enum(['development', 'test', 'production']).default('production'),
  API_HOST: z.string().min(1).default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  /** Public URL of the instance; state-changing requests must come from its origin (CSRF). */
  PUBLIC_URL: z.url({ protocol: /^https?$/ }),
  /** Connection of the app role (no DDL). */
  DATABASE_URL: z.url(),
  /** Root folder of the file storage volume (StorageAdapter, filesystem driver). */
  FILE_STORAGE_DIR: z.string().min(1),
  /** Reverse proxies in front of the API that append to X-Forwarded-For (Caddy: 1). */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  /** Signs session cookies, encrypts TOTP secrets, keys recovery-code hashes. ≥ 32 random chars. */
  AUTH_SECRET: z.string().min(32),
  /** First-start setup is open only with this value (and only while no user exists). */
  SETUP_TOKEN: optionalText(z.string().min(24).max(200)),
  /** A session ends after this long without activity. */
  SESSION_IDLE_MINUTES: z.coerce
    .number()
    .int()
    .min(5)
    .max(7 * 24 * 60)
    .default(12 * 60),
  /** A session ends this long after sign-in, active or not. */
  SESSION_MAX_AGE_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  /** k-anonymity check of new passwords against known breaches (off for air-gapped instances). */
  PASSWORD_BREACH_CHECK: z.enum(['on', 'off']).default('on'),
  /** System mail (worker). TLS is enforced except for a loopback mail catcher in development. */
  SMTP_HOST: optionalText(z.string().min(1).max(253)),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_USER: optionalText(z.string().max(254)),
  SMTP_PASSWORD: optionalText(z.string().max(500)),
  SMTP_FROM: optionalText(z.string().min(3).max(254)),
});

const MASTER_KEY_VARIABLE = /^SECRETS_MASTER_KEY_V([1-9]\d{0,2})$/;

/**
 * Every secret published in `.env.example` carries this marker (the master key in its decoded
 * bytes). Such a value is public knowledge, so a production instance refuses to start with it.
 */
const EXAMPLE_SECRET_MARKER = 'dev-only';

/** What a production instance additionally requires; reports variable names only. */
function productionProblems(
  env: z.infer<typeof envSchema>,
  masterKeys: ReadonlyMap<number, Uint8Array>,
): string[] {
  const problems: string[] = [];
  if (new URL(env.PUBLIC_URL).protocol !== 'https:') {
    problems.push('PUBLIC_URL: must be https in production');
  }
  if (env.AUTH_SECRET.includes(EXAMPLE_SECRET_MARKER)) {
    problems.push('AUTH_SECRET: the example value must be replaced in production');
  }
  for (const [version, key] of masterKeys) {
    if (Buffer.from(key).toString('latin1').includes(EXAMPLE_SECRET_MARKER)) {
      problems.push(
        `SECRETS_MASTER_KEY_V${version}: the example value must be replaced in production`,
      );
    }
  }
  return problems;
}

export type Env = z.infer<typeof envSchema> & {
  /** `FILE_STORAGE_DIR`, resolved to an absolute path. */
  readonly fileStorageRoot: string;
  /** Master keys by version (`SECRETS_MASTER_KEY_V1`, `…_V2`, …); the newest encrypts. */
  readonly masterKeys: ReadonlyMap<number, Uint8Array>;
  /** Values that must never appear in a log line. */
  readonly secretValues: readonly string[];
  /** Which mail servers the workspaces' mailboxes may reach (`MAIL_*`, kernel/mail). */
  readonly mailPolicy: MailPolicy;
  /** Which addresses an AI provider may be reached at (`AI_ALLOW_PRIVATE_HOSTS`, kernel/ai). */
  readonly aiPolicy: AiPolicy;
  /** Settings that are ignored or risky; logged at start-up. */
  readonly warnings: readonly string[];
};

/**
 * At least one version is required, not a particular one: after a key change and `reseal`, the
 * old version is removed (docs/betrieb.md §8). Unset and empty are the same – the container
 * entrypoint passes an emptied secret file as "not set". A secret sealed with a version that is
 * gone stays unreadable; `reseal --check` reports it.
 */
function readMasterKeys(source: NodeJS.ProcessEnv, problems: string[]): Map<number, Uint8Array> {
  const keys = new Map<number, Uint8Array>();
  let malformed = false;
  for (const [name, value] of Object.entries(source)) {
    const match = MASTER_KEY_VARIABLE.exec(name);
    if (!match || value === undefined || value === '') continue;
    try {
      keys.set(Number(match[1]), decodeMasterKey(value));
    } catch {
      malformed = true;
      problems.push(`${name}: expected 32 bytes, Base64-encoded`);
    }
  }
  if (keys.size === 0 && !malformed) {
    problems.push('SECRETS_MASTER_KEY_V1: required (at least one SECRETS_MASTER_KEY_V<n>)');
  }
  return keys;
}

function passwordOf(url: string): string[] {
  try {
    const password = decodeURIComponent(new URL(url).password);
    return password ? [password] : [];
  } catch {
    return [];
  }
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // Safe by default: a missing or empty NODE_ENV means production – Secure cookies, HSTS, the
  // private-address switches without effect. Development scripts set NODE_ENV=development
  // explicitly. The value is written back to the source, so every later reader of the
  // environment (the mail, AI and webhook policies read process.env themselves) sees the same
  // mode as this configuration.
  if (!source['NODE_ENV']) source['NODE_ENV'] = 'production';
  const result = envSchema.safeParse(source);
  // Report only which variables are wrong, never their values.
  const problems = result.success
    ? []
    : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
  const masterKeys = readMasterKeys(source, problems);
  const mail = mailPolicyFromEnv(source);
  problems.push(...mail.problems);
  const ai = aiPolicyFromEnv(source);
  problems.push(...ai.problems);
  if (!result.success || problems.length > 0) {
    throw new Error(`Invalid environment configuration:\n  ${problems.join('\n  ')}`);
  }
  const env = result.data;
  if (env.NODE_ENV === 'production') {
    const unsafe = productionProblems(env, masterKeys);
    if (unsafe.length > 0) {
      throw new Error(`Invalid environment configuration:\n  ${unsafe.join('\n  ')}`);
    }
  }
  return {
    ...env,
    fileStorageRoot: path.resolve(env.FILE_STORAGE_DIR),
    masterKeys,
    secretValues: [
      ...passwordOf(env.DATABASE_URL),
      ...Object.entries(source)
        .filter(([name]) => MASTER_KEY_VARIABLE.test(name))
        .map(([, value]) => value ?? '')
        .filter((value) => value.length > 0),
      env.AUTH_SECRET,
      ...(env.SETUP_TOKEN ? [env.SETUP_TOKEN] : []),
      ...(env.SMTP_PASSWORD ? [env.SMTP_PASSWORD] : []),
    ],
    mailPolicy: mail.policy,
    aiPolicy: ai.policy,
    warnings: [...mail.warnings, ...ai.warnings],
  };
}

const MINUTE_MS = 60 * 1000;

/** Settings of sign-in and sessions (kernel/auth). */
export function identitySettings(env: Env): IdentitySettings {
  return {
    secret: env.AUTH_SECRET,
    publicUrl: env.PUBLIC_URL,
    production: env.NODE_ENV === 'production',
    sessionIdleMs: env.SESSION_IDLE_MINUTES * MINUTE_MS,
    sessionMaxAgeMs: env.SESSION_MAX_AGE_DAYS * 24 * 60 * MINUTE_MS,
    setupToken: env.SETUP_TOKEN,
    breachCheck: env.PASSWORD_BREACH_CHECK === 'on',
  };
}

/**
 * SMTP settings of the worker, or undefined when no mail server is configured. In production a
 * mail server is required; plain SMTP only towards a loopback mail catcher in development.
 */
export function smtpSettings(env: Env): SmtpSettings | undefined {
  if (!env.SMTP_HOST) {
    if (env.NODE_ENV === 'production')
      throw new Error('Invalid environment configuration:\n  SMTP_HOST: required in production');
    return undefined;
  }
  if (!env.SMTP_FROM)
    throw new Error('Invalid environment configuration:\n  SMTP_FROM: required with SMTP_HOST');
  return {
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    user: env.SMTP_USER,
    password: env.SMTP_PASSWORD,
    from: env.SMTP_FROM,
    allowInsecure: env.NODE_ENV === 'development' && isLoopbackHost(env.SMTP_HOST),
  };
}
