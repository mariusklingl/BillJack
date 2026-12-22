// MCP tools across the books: the global search, suggestions bank line ↔ document and their
// confirmation, and the figures of the EÜR.
import { confirmSuggestionsRequestSchema, idSchema, searchQuerySchema } from '@billjack/contracts';
import { z } from 'zod';
import { defineTool, queryOf, segment, single } from '../tool.ts';

export const searchTools = [
  defineTool({
    name: 'search',
    title: 'Search everything',
    description:
      'Searches contacts, invoices, corrections, receipts, products and bank transactions at ' +
      'once – by name, number, amount text or reference, typos included. At most a few hits per ' +
      'kind, each with its kind and ID for the matching *_get tool. Drafts are not found here; ' +
      'use invoices_search or receipts_search with the tab `draft`.',
    scope: 'read',
    readOnly: true,
    input: searchQuerySchema,
    run: (input, api) => single(api, { method: 'GET', path: '/search', query: queryOf(input) }),
  }),
];

export const allocationTools = [
  defineTool({
    name: 'allocation_suggestions_list',
    title: 'Suggestions for a bank transaction',
    description:
      'The open suggestions for one bank transaction: which invoices or receipts it probably ' +
      'pays (with the reasons and a tier: sure, likely, possible) or which category a rule ' +
      'proposes. Reads only – nothing is booked. `bulkConfirmable` marks the suggestions ' +
      'allocation_confirm accepts.',
    scope: 'read',
    readOnly: true,
    input: z.object({
      transactionId: idSchema.describe('ID of the bank transaction (UUID)'),
    }),
    run: (input, api) =>
      single(api, {
        method: 'GET',
        path: `/allocation/transactions/${segment(input.transactionId)}/suggestions`,
      }),
  }),
  defineTool({
    name: 'allocation_confirm',
    title: 'Confirm sure suggestions',
    description:
      'Books the given suggestions: the bank transaction is allocated to the suggested ' +
      'documents. Only suggestions marked `bulkConfirmable` (a sure match) are booked; every ' +
      'other one is skipped and named with its reason. An allocation is never deleted – it can ' +
      'only be reversed by a counter entry in the app. Ask the person before booking.',
    scope: 'bank',
    readOnly: false,
    input: confirmSuggestionsRequestSchema,
    run: (input, api) =>
      single(api, { method: 'POST', path: '/allocation/suggestions/confirm', body: input }),
  }),
];

export const reportTools = [
  defineTool({
    name: 'euer_figures',
    title: 'EÜR figures',
    description:
      'The cash-basis profit statement (Anlage EÜR) of a year, or of one quarter or month of ' +
      'it: every line of the form with its value, the sums of income and expenses and the ' +
      'profit, in integer cents. Figures of a year that is not closed yet can still change. ' +
      'This is bookkeeping, not tax advice.',
    scope: 'read',
    readOnly: true,
    input: z.object({
      year: z.number().int().min(2020).max(2100),
      quarter: z.number().int().min(1).max(4).optional().describe('Not together with month'),
      month: z.number().int().min(1).max(12).optional().describe('Not together with quarter'),
    }),
    run: (input, api) =>
      single(api, { method: 'GET', path: '/reports/euer', query: queryOf(input) }),
  }),
];
