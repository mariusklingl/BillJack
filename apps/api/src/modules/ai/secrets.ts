// The provider key, sealed (`key.ts`) – announced so `reseal` reaches it after a key change.
import { schema } from '@billjack/db';
import { defineSealedColumn } from '../../kernel/index.ts';
import { KEY_PURPOSE } from './key.ts';

const settings = schema.aiSettings;

export const aiSecrets = [
  defineSealedColumn({
    name: 'ai.api_key',
    purpose: KEY_PURPOSE,
    table: settings,
    id: settings.id,
    workspaceId: settings.workspaceId,
    ciphertext: settings.apiKeyEnc,
    keyVersion: settings.apiKeyKeyVersion,
  }),
];
