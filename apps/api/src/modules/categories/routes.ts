// `/api/v1/categories` – validation and service calls only.
import {
  categoryListQuerySchema,
  categoryListResponseSchema,
  categorySchema,
  createCategoryRequestSchema,
  euerPositionsQuerySchema,
  euerPositionsResponseSchema,
  idSchema,
  setCategoryFavoriteRequestSchema,
  updateCategoryRequestSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import { access, validate, type AppEnv } from '../../kernel/index.ts';
import {
  archiveCategory,
  createCategory,
  listCategories,
  selectablePositions,
  setFavorite,
  unarchiveCategory,
  updateCategory,
} from './service.ts';

const idParam = z.object({ id: idSchema });

export const categoryRoutes = new Hono<AppEnv>()
  .get(
    '/',
    access({ kind: 'workspace', permission: 'read', token: 'read' }),
    validate('query', categoryListQuerySchema),
    async (c) =>
      c.json(
        categoryListResponseSchema.parse(await listCategories(c.get('ctx'), c.req.valid('query'))),
      ),
  )
  .get(
    '/euer-positions',
    access({ kind: 'workspace', permission: 'read', token: 'read' }),
    validate('query', euerPositionsQuerySchema),
    (c) => {
      const year = c.req.valid('query').year ?? Number(c.get('ctx').clock.today().slice(0, 4));
      return c.json(euerPositionsResponseSchema.parse(selectablePositions(year)));
    },
  )
  .post(
    '/',
    access({ kind: 'workspace', permission: 'manage' }),
    validate('json', createCategoryRequestSchema),
    async (c) =>
      c.json(categorySchema.parse(await createCategory(c.get('ctx'), c.req.valid('json'))), 201),
  )
  .patch(
    '/:id',
    access({ kind: 'workspace', permission: 'manage' }),
    validate('param', idParam),
    validate('json', updateCategoryRequestSchema),
    async (c) =>
      c.json(
        categorySchema.parse(
          await updateCategory(c.get('ctx'), c.req.valid('param').id, c.req.valid('json')),
        ),
      ),
  )
  .post(
    '/:id/archive',
    access({ kind: 'workspace', permission: 'manage' }),
    validate('param', idParam),
    async (c) =>
      c.json(categorySchema.parse(await archiveCategory(c.get('ctx'), c.req.valid('param').id))),
  )
  .post(
    '/:id/unarchive',
    access({ kind: 'workspace', permission: 'manage' }),
    validate('param', idParam),
    async (c) =>
      c.json(categorySchema.parse(await unarchiveCategory(c.get('ctx'), c.req.valid('param').id))),
  )
  .put(
    '/:id/favorite',
    access({ kind: 'workspace', permission: 'read' }),
    validate('param', idParam),
    validate('json', setCategoryFavoriteRequestSchema),
    async (c) =>
      c.json(
        categorySchema.parse(
          await setFavorite(c.get('ctx'), c.req.valid('param').id, c.req.valid('json').favorite),
        ),
      ),
  );
