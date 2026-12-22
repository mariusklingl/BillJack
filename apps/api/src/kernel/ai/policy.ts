// Which addresses the AI provider of a workspace may be reached at (docs/security.md §6).
// Read from the environment once, at start-up; `env.ts` reports problems and
// warnings.
//   AI_ALLOW_PRIVATE_HOSTS  true: a base address may point to a private, loopback or link-local
//                           address – for a locally run model or gateway in development and
//                           tests. Without effect in production. https is required anyway.
// The provider key is NOT read from the environment: it is stored per workspace.
import { z } from 'zod';

export interface AiPolicy {
  /** Private targets allowed – never in production. */
  readonly allowPrivateHosts: boolean;
}

/** The safe default: public addresses only. */
export const STRICT_AI_POLICY: AiPolicy = { allowPrivateHosts: false };

const aiEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  AI_ALLOW_PRIVATE_HOSTS: z.enum(['true', 'false']).default('false'),
});

export interface AiPolicyResult {
  readonly policy: AiPolicy;
  /** Problems with variable names only, never values. */
  readonly problems: readonly string[];
  readonly warnings: readonly string[];
}

/** The policy of this process. Unset or empty variables mean the strict default. */
export function aiPolicyFromEnv(source: NodeJS.ProcessEnv): AiPolicyResult {
  const cleaned = Object.fromEntries(
    ['NODE_ENV', 'AI_ALLOW_PRIVATE_HOSTS']
      .map((name) => [name, source[name]] as const)
      .filter(([, value]) => value !== undefined && value !== ''),
  );
  const parsed = aiEnvSchema.safeParse(cleaned);
  if (!parsed.success) {
    return {
      policy: STRICT_AI_POLICY,
      problems: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
      warnings: [],
    };
  }
  const env = parsed.data;
  if (env.AI_ALLOW_PRIVATE_HOSTS === 'true' && env.NODE_ENV === 'production') {
    return {
      policy: STRICT_AI_POLICY,
      problems: [],
      warnings: [
        'AI_ALLOW_PRIVATE_HOSTS is ignored in production: private AI addresses stay blocked',
      ],
    };
  }
  return {
    policy: { allowPrivateHosts: env.AI_ALLOW_PRIVATE_HOSTS === 'true' },
    problems: [],
    warnings: [],
  };
}
