// `/api/v1/inbox` – validation and service calls only. The settings name the folders of the
// mailbox: reading and changing them needs `manage` and is not open to API tokens; "jetzt
// abrufen", discarding and confirming checked bank details need `write` (sessions only). The list
// and its entries need `read` (token scope `read`).
import {
  idSchema,
  inboxFetchResponseSchema,
  inboxItemListQuerySchema,
  inboxItemPageSchema,
  inboxItemResponseSchema,
  inboxSettingsSchema,
  receiptFileQuerySchema,
  saveInboxSettingsRequestSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import { access, validate, type AppEnv } from '../../kernel/index.ts';
import { confirmBankDetails, dismissItem, fileOfItem, getItem, listItems } from './items.ts';
import { getSettings, requestFetch, saveSettings } from './settings.ts';

const idParam = z.object({ id: idSchema });

const read = access({ kind: 'workspace', permission: 'read', token: 'read' });
const write = access({ kind: 'workspace', permission: 'write' });
const manage = access({ kind: 'workspace', permission: 'manage' });

export const inboxRoutes = new Hono<AppEnv>()
  .get('/settings', manage, async (c) =>
    c.json(inboxSettingsSchema.parse(await getSettings(c.get('ctx')))),
  )
  .put('/settings', manage, validate('json', saveInboxSettingsRequestSchema), async (c) =>
    c.json(inboxSettingsSchema.parse(await saveSettings(c.get('ctx'), c.req.valid('json')))),
  )
  .post('/fetch', write, async (c) =>
    c.json(inboxFetchResponseSchema.parse({ status: await requestFetch(c.get('ctx')) }), 202),
  )
  .get('/items', read, validate('query', inboxItemListQuerySchema), async (c) =>
    c.json(inboxItemPageSchema.parse(await listItems(c.get('ctx'), c.req.valid('query')))),
  )
  .get('/items/:id', read, validate('param', idParam), async (c) =>
    c.json(
      inboxItemResponseSchema.parse({ item: await getItem(c.get('ctx'), c.req.valid('param').id) }),
    ),
  )
  .get(
    '/items/:id/file',
    read,
    validate('param', idParam),
    validate('query', receiptFileQuerySchema),
    async (c) =>
      fileOfItem(c.get('ctx'), c.req.valid('param').id, c.req.valid('query').download === '1'),
  )
  .post('/items/:id/dismiss', write, validate('param', idParam), async (c) =>
    c.json(
      inboxItemResponseSchema.parse({
        item: await dismissItem(c.get('ctx'), c.req.valid('param').id),
      }),
    ),
  )
  .post('/items/:id/confirm-bank-details', write, validate('param', idParam), async (c) =>
    c.json(
      inboxItemResponseSchema.parse({
        item: await confirmBankDetails(c.get('ctx'), c.req.valid('param').id),
      }),
    ),
  );
