import { z } from 'zod';
import { idSchema, instantSchema } from '../common.ts';
import { tokenScopeSchema } from '../kernel/roles.ts';
import { webhookEventTypeSchema, webhookPauseReasonSchema } from '../api-access.ts';
import { defineEvent } from './define.ts';

// Events of the API access. They name IDs, scopes and event types only –
// never a token, a secret, a token name or a target URL. None of them can be sent by a webhook
// (`WEBHOOK_EVENT_TYPES`), so a webhook never reports on itself.

export const ApiTokenCreated = defineEvent(
  'api_token.created',
  1,
  z.object({
    tokenId: idSchema,
    userId: idSchema,
    scopes: z.array(tokenScopeSchema),
    expiresAt: instantSchema,
  }),
);

export const ApiTokenRevoked = defineEvent(
  'api_token.revoked',
  1,
  z.object({ tokenId: idSchema, userId: idSchema }),
);

export const WebhookCreated = defineEvent(
  'webhook.created',
  1,
  z.object({ webhookId: idSchema, events: z.array(webhookEventTypeSchema) }),
);

export const WebhookUpdated = defineEvent(
  'webhook.updated',
  1,
  z.object({ webhookId: idSchema, fields: z.array(z.enum(['url', 'description', 'events'])) }),
);

export const WebhookSecretRotated = defineEvent(
  'webhook.secret_rotated',
  1,
  z.object({ webhookId: idSchema }),
);

export const WebhookPaused = defineEvent(
  'webhook.paused',
  1,
  z.object({ webhookId: idSchema, reason: webhookPauseReasonSchema }),
);

export const WebhookResumed = defineEvent('webhook.resumed', 1, z.object({ webhookId: idSchema }));

export const WebhookDeleted = defineEvent('webhook.deleted', 1, z.object({ webhookId: idSchema }));
