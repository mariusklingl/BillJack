// The provider key of a workspace, sealed by the kernel's keyring (purpose `ai.api_key`). It is
// opened only right before a call and only handed to the provider – never returned or logged.
import { secrets, type Ctx } from '../../kernel/index.ts';
import type * as repo from './repo.ts';

export const KEY_PURPOSE = 'ai.api_key';

/** The opened key, or `null` when none is stored or it cannot be opened (master key changed). */
export async function openKey(ctx: Ctx, row: repo.SettingsRow): Promise<string | null> {
  if (row.apiKeyEnc === null || row.apiKeyKeyVersion === null) return null;
  try {
    return await secrets.open(ctx, KEY_PURPOSE, {
      ciphertext: row.apiKeyEnc,
      keyVersion: row.apiKeyKeyVersion,
    });
  } catch {
    return null;
  }
}
