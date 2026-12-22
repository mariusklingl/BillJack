// `/api/v1/api-access` – validation and service calls only. Tokens and webhooks are reachable with
// a session only, never with an API token: a token cannot create, widen or reveal tokens,
// and cannot send the workspace's data somewhere new. Creating a token or a webhook, changing a
// target and rotating a secret need a fresh password/second-factor check.
// - Tokens: every member manages their own (`read`); an owner sees and revokes all.
// - Webhooks: owners only (`manage`).
import {
  apiTokenListResponseSchema,
  apiTokenSchema,
  createApiTokenRequestSchema,
  createApiTokenResponseSchema,
  createWebhookRequestSchema,
  idSchema,
  updateWebhookRequestSchema,
  webhookDeliveryListQuerySchema,
  webhookDeliveryListResponseSchema,
  webhookListResponseSchema,
  webhookSchema,
  webhookTestResponseSchema,
  webhookWithSecretResponseSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import { access, validate, type AppEnv } from '../../kernel/index.ts';
import type { ApiAccessDeps } from './deps.ts';
import { createToken, listTokens, revokeToken } from './tokens.ts';
import {
  createWebhook,
  deleteWebhook,
  listDeliveries,
  listWebhooks,
  pauseWebhook,
  resumeWebhook,
  rotateSecret,
  testWebhook,
  updateWebhook,
} from './webhooks.ts';

const idParam = z.object({ id: idSchema });

const own = access({ kind: 'workspace', permission: 'read' });
const manage = access({ kind: 'workspace', permission: 'manage' });
const manageConfirmed = access({ kind: 'workspace', permission: 'manage', reauth: true });
// Their answers show a token or a signing secret exactly once – never stored for a replay.
const newToken = access({
  kind: 'workspace',
  permission: 'read',
  reauth: true,
  secretResponse: true,
});
const newSecret = access({
  kind: 'workspace',
  permission: 'manage',
  reauth: true,
  secretResponse: true,
});

export function apiAccessRoutes(deps: ApiAccessDeps) {
  return new Hono<AppEnv>()
    .get('/tokens', own, async (c) =>
      c.json(apiTokenListResponseSchema.parse(await listTokens(c.get('ctx')))),
    )
    .post('/tokens', newToken, validate('json', createApiTokenRequestSchema), async (c) =>
      c.json(
        createApiTokenResponseSchema.parse(await createToken(c.get('ctx'), c.req.valid('json'))),
        201,
      ),
    )
    .post('/tokens/:id/revoke', own, validate('param', idParam), async (c) =>
      c.json(apiTokenSchema.parse(await revokeToken(c.get('ctx'), c.req.valid('param').id))),
    )
    .get('/webhooks', manage, async (c) =>
      c.json(webhookListResponseSchema.parse(await listWebhooks(c.get('ctx')))),
    )
    .post('/webhooks', newSecret, validate('json', createWebhookRequestSchema), async (c) =>
      c.json(
        webhookWithSecretResponseSchema.parse(
          await createWebhook(c.get('ctx'), deps, c.req.valid('json')),
        ),
        201,
      ),
    )
    .patch(
      '/webhooks/:id',
      manageConfirmed,
      validate('param', idParam),
      validate('json', updateWebhookRequestSchema),
      async (c) =>
        c.json(
          webhookSchema.parse(
            await updateWebhook(c.get('ctx'), deps, c.req.valid('param').id, c.req.valid('json')),
          ),
        ),
    )
    .delete('/webhooks/:id', manage, validate('param', idParam), async (c) => {
      await deleteWebhook(c.get('ctx'), c.req.valid('param').id);
      return c.body(null, 204);
    })
    .post('/webhooks/:id/pause', manage, validate('param', idParam), async (c) =>
      c.json(webhookSchema.parse(await pauseWebhook(c.get('ctx'), c.req.valid('param').id))),
    )
    .post('/webhooks/:id/resume', manage, validate('param', idParam), async (c) =>
      c.json(webhookSchema.parse(await resumeWebhook(c.get('ctx'), c.req.valid('param').id))),
    )
    .post('/webhooks/:id/rotate-secret', newSecret, validate('param', idParam), async (c) =>
      c.json(
        webhookWithSecretResponseSchema.parse(
          await rotateSecret(c.get('ctx'), c.req.valid('param').id),
        ),
      ),
    )
    .post('/webhooks/:id/test', manage, validate('param', idParam), async (c) =>
      c.json(
        webhookTestResponseSchema.parse({
          delivery: await testWebhook(c.get('ctx'), c.req.valid('param').id),
        }),
        202,
      ),
    )
    .get(
      '/webhooks/:id/deliveries',
      manage,
      validate('param', idParam),
      validate('query', webhookDeliveryListQuerySchema),
      async (c) =>
        c.json(
          webhookDeliveryListResponseSchema.parse(
            await listDeliveries(c.get('ctx'), c.req.valid('param').id, c.req.valid('query')),
          ),
        ),
    );
}
