// `/api/v1/delivery` – validation and service calls only. The mailbox holds passwords: reading
// and changing it needs `manage` and is not open to API tokens. The delivery log needs `read`;
// composing and sending need `write`.
import {
  idSchema,
  mailAccountResponseSchema,
  mailAccountSchema,
  mailAccountTestResponseSchema,
  mailComposeQuerySchema,
  mailComposeSchema,
  mailMessageListQuerySchema,
  mailMessageListResponseSchema,
  mailMessageSchema,
  saveMailAccountRequestSchema,
  sendDocumentRequestSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import { access, validate, type AppEnv } from '../../kernel/index.ts';
import { getAccount, saveAccount, testAccount } from './account.ts';
import type { DeliveryDeps } from './deps.ts';
import { composeFor, listMessagesOf, resendMessage, sendDocument } from './messages.ts';

const idParam = z.object({ id: idSchema });

const read = access({ kind: 'workspace', permission: 'read', token: 'read' });
const write = access({ kind: 'workspace', permission: 'write' });
const send = access({ kind: 'workspace', permission: 'write', token: 'send' });
const manage = access({ kind: 'workspace', permission: 'manage' });
// Storing mailbox credentials needs a fresh check of password and second factor.
const manageConfirmed = access({ kind: 'workspace', permission: 'manage', reauth: true });

export function deliveryRoutes(deps: DeliveryDeps) {
  return new Hono<AppEnv>()
    .get('/account', manage, async (c) =>
      c.json(mailAccountResponseSchema.parse({ account: await getAccount(c.get('ctx')) })),
    )
    .put('/account', manageConfirmed, validate('json', saveMailAccountRequestSchema), async (c) =>
      c.json(mailAccountSchema.parse(await saveAccount(c.get('ctx'), deps, c.req.valid('json')))),
    )
    .post('/account/test', manage, async (c) =>
      c.json(mailAccountTestResponseSchema.parse(await testAccount(c.get('ctx'), deps))),
    )
    .get('/compose', write, validate('query', mailComposeQuerySchema), async (c) => {
      const query = c.req.valid('query');
      const compose = await composeFor(c.get('ctx'), {
        type: query.entityType,
        id: query.entityId,
      });
      return c.json(mailComposeSchema.parse(compose));
    })
    .get('/messages', read, validate('query', mailMessageListQuerySchema), async (c) => {
      const query = c.req.valid('query');
      const items = await listMessagesOf(c.get('ctx'), {
        type: query.entityType,
        id: query.entityId,
      });
      return c.json(mailMessageListResponseSchema.parse({ items }));
    })
    .post('/messages', send, validate('json', sendDocumentRequestSchema), async (c) =>
      c.json(mailMessageSchema.parse(await sendDocument(c.get('ctx'), c.req.valid('json'))), 202),
    )
    .post('/messages/:id/resend', send, validate('param', idParam), async (c) =>
      c.json(
        mailMessageSchema.parse(await resendMessage(c.get('ctx'), c.req.valid('param').id)),
        202,
      ),
    );
}
