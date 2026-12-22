// The signing secrets of webhooks, sealed (`webhooks.ts`) – announced so `reseal` reaches them
// after a key change.
import { schema } from '@billjack/db';
import { isNull } from 'drizzle-orm';
import { defineSealedColumn } from '../../kernel/index.ts';
import { WEBHOOK_SECRET_PURPOSE } from './signature.ts';

const webhooks = schema.webhooks;

export const apiAccessSecrets = [
  defineSealedColumn({
    name: 'api-access.webhook_secret',
    purpose: WEBHOOK_SECRET_PURPOSE,
    table: webhooks,
    id: webhooks.id,
    workspaceId: webhooks.workspaceId,
    ciphertext: webhooks.secretEnc,
    keyVersion: webhooks.secretKeyVersion,
    // A deleted webhook signs nothing any more, and the database lets its row no longer change
    // (`webhooks_guard`). Its secret stays sealed with the old version – useless to anyone.
    where: isNull(webhooks.deletedAt),
  }),
];
