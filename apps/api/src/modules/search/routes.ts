// `/api/v1/search` – validation and service calls only.
import {
  searchQuerySchema,
  searchRebuildResponseSchema,
  searchResponseSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { access, validate, type AppEnv } from '../../kernel/index.ts';
import { rebuildByPerson, search } from './service.ts';

export const searchRoutes = new Hono<AppEnv>()
  .get(
    '/',
    access({ kind: 'workspace', permission: 'read', token: 'read' }),
    validate('query', searchQuerySchema),
    async (c) =>
      c.json(searchResponseSchema.parse(await search(c.get('ctx'), c.req.valid('query').q))),
  )
  .post('/rebuild', access({ kind: 'workspace', permission: 'manage' }), async (c) =>
    c.json(searchRebuildResponseSchema.parse(await rebuildByPerson(c.get('ctx')))),
  );
