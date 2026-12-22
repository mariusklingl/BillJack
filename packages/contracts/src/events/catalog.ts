import { z } from 'zod';
import { idSchema } from '../common.ts';
import { productKindSchema } from '../catalog.ts';
import { defineEvent } from './define.ts';

// Events of the catalog module (products and services).

export const ProductCreated = defineEvent(
  'product.created',
  1,
  z.object({ productId: idSchema, kind: productKindSchema }),
);

export const ProductUpdated = defineEvent(
  'product.updated',
  1,
  z.object({ productId: idSchema, fields: z.array(z.string()) }),
);

export const ProductArchived = defineEvent(
  'product.archived',
  1,
  z.object({ productId: idSchema }),
);

export const ProductUnarchived = defineEvent(
  'product.unarchived',
  1,
  z.object({ productId: idSchema }),
);
