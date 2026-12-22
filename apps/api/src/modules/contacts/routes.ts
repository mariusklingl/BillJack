// `/api/v1/contacts` – validation and service calls only.
import {
  contactListQuerySchema,
  contactListResponseSchema,
  contactSchema,
  createContactRequestSchema,
  idSchema,
  updateContactRequestSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import { access, validate, type AppEnv } from '../../kernel/index.ts';
import {
  archiveContact,
  createContact,
  listContacts,
  requireContact,
  unarchiveContact,
  updateContact,
} from './service.ts';

const idParam = z.object({ id: idSchema });

export const contactRoutes = new Hono<AppEnv>()
  .get(
    '/',
    access({ kind: 'workspace', permission: 'read', token: 'read' }),
    validate('query', contactListQuerySchema),
    async (c) =>
      c.json(
        contactListResponseSchema.parse(await listContacts(c.get('ctx'), c.req.valid('query'))),
      ),
  )
  .post(
    '/',
    access({ kind: 'workspace', permission: 'write', token: 'draft' }),
    validate('json', createContactRequestSchema),
    async (c) =>
      c.json(contactSchema.parse(await createContact(c.get('ctx'), c.req.valid('json'))), 201),
  )
  .get(
    '/:id',
    access({ kind: 'workspace', permission: 'read', token: 'read' }),
    validate('param', idParam),
    async (c) =>
      c.json(contactSchema.parse(await requireContact(c.get('ctx'), c.req.valid('param').id))),
  )
  .patch(
    '/:id',
    access({ kind: 'workspace', permission: 'write', token: 'draft' }),
    validate('param', idParam),
    validate('json', updateContactRequestSchema),
    async (c) =>
      c.json(
        contactSchema.parse(
          await updateContact(c.get('ctx'), c.req.valid('param').id, c.req.valid('json')),
        ),
      ),
  )
  .post(
    '/:id/archive',
    access({ kind: 'workspace', permission: 'write', token: 'draft' }),
    validate('param', idParam),
    async (c) =>
      c.json(contactSchema.parse(await archiveContact(c.get('ctx'), c.req.valid('param').id))),
  )
  .post(
    '/:id/unarchive',
    access({ kind: 'workspace', permission: 'write', token: 'draft' }),
    validate('param', idParam),
    async (c) =>
      c.json(contactSchema.parse(await unarchiveContact(c.get('ctx'), c.req.valid('param').id))),
  );
