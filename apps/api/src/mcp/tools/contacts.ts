// MCP tools of the contacts and products (master data).
import {
  contactListQuerySchema,
  createContactRequestSchema,
  idSchema,
  productListQuerySchema,
} from '@billjack/contracts';
import { z } from 'zod';
import { defineTool, queryOf, segment, single } from '../tool.ts';

const byId = z.object({ id: idSchema.describe('ID of the record (UUID)') });

export const contactTools = [
  defineTool({
    name: 'contacts_search',
    title: 'Search contacts',
    description:
      'Lists contacts (customers, suppliers, partners, leads), 50 per page by default. `q` searches ' +
      'name, number and e-mail; `cursor` from `nextCursor` fetches the next page.',
    scope: 'read',
    readOnly: true,
    input: contactListQuerySchema,
    run: (input, api) => single(api, { method: 'GET', path: '/contacts', query: queryOf(input) }),
  }),
  defineTool({
    name: 'contacts_get',
    title: 'Read a contact',
    description: 'One contact with addresses, contact details and payment terms.',
    scope: 'read',
    readOnly: true,
    input: byId,
    run: (input, api) => single(api, { method: 'GET', path: `/contacts/${segment(input.id)}` }),
  }),
  defineTool({
    name: 'contacts_create',
    title: 'Create a contact',
    description:
      'Creates a contact. Every field is required: send `null`, `[]` or `{}` for empty ones. ' +
      '`kind` is `organization` (needs `organizationName`) or `person` (needs `lastName`); ' +
      '`roles` from customer, supplier, partner, lead. The number is assigned when left out.',
    scope: 'draft',
    readOnly: false,
    input: createContactRequestSchema,
    run: (input, api) => single(api, { method: 'POST', path: '/contacts', body: input }),
  }),
  defineTool({
    name: 'products_search',
    title: 'Search products and services',
    description:
      'Lists the products and services of the catalogue with their net prices in cents, 50 per ' +
      'page by default.',
    scope: 'read',
    readOnly: true,
    input: productListQuerySchema,
    run: (input, api) => single(api, { method: 'GET', path: '/products', query: queryOf(input) }),
  }),
];
