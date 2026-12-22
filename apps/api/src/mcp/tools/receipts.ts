// MCP tools of the receipts, the bank transactions and the open items.
import { idSchema, receiptListQuerySchema, transactionListQuerySchema } from '@billjack/contracts';
import { z } from 'zod';
import { defineTool, queryOf, segment, single, type ToolOutcome } from '../tool.ts';

export const receiptTools = [
  defineTool({
    name: 'receipts_search',
    title: 'Search receipts',
    description:
      'Lists receipts (expenses and other income), newest first, 50 per page by default. `tab` ' +
      'filters by state; `q` searches number, other side, notes and items; amounts are cents.',
    scope: 'read',
    readOnly: true,
    input: receiptListQuerySchema,
    run: (input, api) => single(api, { method: 'GET', path: '/receipts', query: queryOf(input) }),
  }),
  defineTool({
    name: 'receipts_get',
    title: 'Read a receipt',
    description: 'One receipt with items, totals (integer cents), category, state and payments.',
    scope: 'read',
    readOnly: true,
    input: z.object({ id: idSchema.describe('ID of the receipt (UUID)') }),
    run: (input, api) => single(api, { method: 'GET', path: `/receipts/${segment(input.id)}` }),
  }),
];

export const bankTools = [
  defineTool({
    name: 'bank_transactions_search',
    title: 'Search bank transactions',
    description:
      'Lists bank transactions, newest first, 50 per page by default. `tab=open` shows those ' +
      'not yet allocated; amounts are signed integer cents (negative = outgoing).',
    scope: 'read',
    readOnly: true,
    input: transactionListQuerySchema,
    run: (input, api) =>
      single(api, { method: 'GET', path: '/bank/transactions', query: queryOf(input) }),
  }),
];

const openItemsInput = z.object({
  limit: z.number().int().min(1).max(200).default(50).describe('At most this many of each side'),
});

export const openItemTools = [
  defineTool({
    name: 'open_items',
    title: 'Open items',
    description:
      'What is still open: unpaid invoices (money to receive) and unpaid receipts (money to pay), ' +
      'each with the open amount in integer cents, oldest due first.',
    scope: 'read',
    readOnly: true,
    input: openItemsInput,
    run: async (input, api): Promise<ToolOutcome> => {
      const query = { tab: 'open', sort: 'due', limit: input.limit };
      const receivable = await api({ method: 'GET', path: '/invoices', query });
      if (!receivable.ok)
        return { ok: false, error: { ...receivable.error, status: receivable.status } };
      const payable = await api({ method: 'GET', path: '/receipts', query });
      if (!payable.ok) return { ok: false, error: { ...payable.error, status: payable.status } };
      return { ok: true, data: { receivable: receivable.body, payable: payable.body } };
    },
  }),
];
