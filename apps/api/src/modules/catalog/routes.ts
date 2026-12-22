// `/api/v1/products` – validation and service calls only.
import {
  createProductRequestSchema,
  idSchema,
  productListQuerySchema,
  productListResponseSchema,
  productSchema,
  updateProductRequestSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import { access, validate, type AppEnv } from '../../kernel/index.ts';
import {
  archiveProduct,
  createProduct,
  listProducts,
  requireProduct,
  unarchiveProduct,
  updateProduct,
} from './service.ts';

const idParam = z.object({ id: idSchema });

export const productRoutes = new Hono<AppEnv>()
  .get(
    '/',
    access({ kind: 'workspace', permission: 'read', token: 'read' }),
    validate('query', productListQuerySchema),
    async (c) =>
      c.json(
        productListResponseSchema.parse(await listProducts(c.get('ctx'), c.req.valid('query'))),
      ),
  )
  .post(
    '/',
    access({ kind: 'workspace', permission: 'write', token: 'draft' }),
    validate('json', createProductRequestSchema),
    async (c) =>
      c.json(productSchema.parse(await createProduct(c.get('ctx'), c.req.valid('json'))), 201),
  )
  .get(
    '/:id',
    access({ kind: 'workspace', permission: 'read', token: 'read' }),
    validate('param', idParam),
    async (c) =>
      c.json(productSchema.parse(await requireProduct(c.get('ctx'), c.req.valid('param').id))),
  )
  .patch(
    '/:id',
    access({ kind: 'workspace', permission: 'write', token: 'draft' }),
    validate('param', idParam),
    validate('json', updateProductRequestSchema),
    async (c) =>
      c.json(
        productSchema.parse(
          await updateProduct(c.get('ctx'), c.req.valid('param').id, c.req.valid('json')),
        ),
      ),
  )
  .post(
    '/:id/archive',
    access({ kind: 'workspace', permission: 'write', token: 'draft' }),
    validate('param', idParam),
    async (c) =>
      c.json(productSchema.parse(await archiveProduct(c.get('ctx'), c.req.valid('param').id))),
  )
  .post(
    '/:id/unarchive',
    access({ kind: 'workspace', permission: 'write', token: 'draft' }),
    validate('param', idParam),
    async (c) =>
      c.json(productSchema.parse(await unarchiveProduct(c.get('ctx'), c.req.valid('param').id))),
  );
