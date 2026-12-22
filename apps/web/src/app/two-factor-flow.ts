import type { Api } from '../api/index.ts';
import { authMemory } from './auth-memory.ts';

/**
 * Starts the second-factor set-up with the password the person just typed (the API asks for it
 * again) and keeps the answer in memory for the set-up page. The password is dropped right after.
 */
export async function beginTwoFactorSetup(api: Api, password: string): Promise<void> {
  const setup = await api.auth.startTwoFactorSetup(password);
  authMemory.holdSetup(setup.totpUri, setup.recoveryCodes);
}
