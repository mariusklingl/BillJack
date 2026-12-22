// MCP tool of the overview: the key figures of the dashboard.
import { dashboardQuerySchema } from '@billjack/contracts';
import { defineTool, queryOf, single } from '../tool.ts';

export const dashboardTools = [
  defineTool({
    name: 'kpis',
    title: 'Key figures of the overview',
    description:
      'The figures of the start page: income, expenses and profit of a year and a month (the ' +
      'same numbers as the EÜR), the twelve months for a chart (null for months that have not ' +
      'begun), open and overdue invoices, bank lines without a document, receipts without a ' +
      'payment, balances, upcoming recurring invoices and the small-business turnover guard. ' +
      '`year` defaults to the current year, `month` to the current month of it; amounts are ' +
      'integer cents.',
    scope: 'read',
    readOnly: true,
    input: dashboardQuerySchema,
    run: (input, api) => single(api, { method: 'GET', path: '/dashboard', query: queryOf(input) }),
  }),
];
