import { describe, expect, it } from 'vitest';
import { aiPolicyFromEnv, STRICT_AI_POLICY } from './policy.ts';

describe('aiPolicyFromEnv', () => {
  it('is strict by default and when empty', () => {
    expect(aiPolicyFromEnv({}).policy).toEqual(STRICT_AI_POLICY);
    expect(aiPolicyFromEnv({ AI_ALLOW_PRIVATE_HOSTS: '' }).policy).toEqual(STRICT_AI_POLICY);
  });

  it('allows private addresses outside production only', () => {
    expect(
      aiPolicyFromEnv({ NODE_ENV: 'development', AI_ALLOW_PRIVATE_HOSTS: 'true' }).policy,
    ).toEqual({ allowPrivateHosts: true });
    const production = aiPolicyFromEnv({ NODE_ENV: 'production', AI_ALLOW_PRIVATE_HOSTS: 'true' });
    expect(production.policy).toEqual(STRICT_AI_POLICY);
    expect(production.warnings).toHaveLength(1);
  });

  it('reports a wrong value by name only', () => {
    const result = aiPolicyFromEnv({ AI_ALLOW_PRIVATE_HOSTS: 'yes-please' });
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toContain('AI_ALLOW_PRIVATE_HOSTS');
    expect(result.problems[0]).not.toContain('yes-please');
  });
});
