// What the AI module gets from outside: how a provider is built from a workspace's key and
// address, which addresses are allowed (`AI_ALLOW_PRIVATE_HOSTS`) and how host names resolve.
// Exchangeable, so tests use the fake provider and invented host names – no test reaches a real
// service. The default is built on first use from the same variable `env.ts` checks at start-up.
import {
  aiPolicyFromEnv,
  createClaudeProvider,
  type AiPolicy,
  type AiProviderFactory,
  type Lookup,
} from '../../kernel/index.ts';

export interface AiDeps {
  readonly policy: AiPolicy;
  /** Builds the provider for one call from the workspace's opened key and address. */
  readonly providerFor: AiProviderFactory;
  /** Tests: resolve invented host names. */
  readonly lookup?: Lookup;
}

let defaultPolicy: AiPolicy | undefined;

function policyFromEnv(): AiPolicy {
  defaultPolicy ??= aiPolicyFromEnv(process.env).policy;
  return defaultPolicy;
}

export const defaultDeps: AiDeps = {
  get policy() {
    return policyFromEnv();
  },
  providerFor: (config) => createClaudeProvider({ ...config, policy: policyFromEnv() }),
};
