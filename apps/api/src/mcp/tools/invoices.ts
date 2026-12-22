// MCP tools of the invoices: search and read, prepare drafts, check, finalize, send.
import {
  createInvoiceDraftRequestSchema,
  finalizeInvoiceRequestSchema,
  idSchema,
  invoiceListQuerySchema,
  MAX_MAIL_RECIPIENTS,
  updateInvoiceDraftRequestSchema,
} from '@billjack/contracts';
import { z } from 'zod';
import { defineTool, queryOf, segment, single } from '../tool.ts';

const invoiceId = idSchema.describe('ID of the invoice (UUID)');

export const invoiceTools = [
  defineTool({
    name: 'invoices_search',
    title: 'Search invoices',
    description:
      'Lists invoices, newest first, 50 per page by default. `tab` filters by state (draft, open, ' +
      'overdue, partially_paid, paid, cancelled); `q` searches number, recipient and subject; ' +
      'amounts are integer cents.',
    scope: 'read',
    readOnly: true,
    input: invoiceListQuerySchema,
    run: (input, api) => single(api, { method: 'GET', path: '/invoices', query: queryOf(input) }),
  }),
  defineTool({
    name: 'invoices_get',
    title: 'Read an invoice',
    description:
      'One invoice with recipient, items, totals (integer cents), state, payments and its ' +
      '`revision` (needed to change or finalize a draft).',
    scope: 'read',
    readOnly: true,
    input: z.object({ id: invoiceId }),
    run: (input, api) => single(api, { method: 'GET', path: `/invoices/${segment(input.id)}` }),
  }),
  defineTool({
    name: 'invoice_draft_create',
    title: 'Create an invoice draft',
    description:
      'Creates an empty invoice draft, with the defaults of the contact when `contactId` is given. ' +
      'Fill it with invoice_draft_update. A draft has no number and is not yet an invoice.',
    scope: 'draft',
    readOnly: false,
    input: createInvoiceDraftRequestSchema,
    run: (input, api) => single(api, { method: 'POST', path: '/invoices', body: input }),
  }),
  defineTool({
    name: 'invoice_draft_update',
    title: 'Change an invoice draft',
    description:
      'Replaces the whole content of a draft. `revision` is the one last read (invoices_get); if ' +
      'the draft changed since, the call fails with INVOICE_DRAFT_STALE and nothing is written – ' +
      'read it again. Amounts are integer cents, quantities thousandths.',
    scope: 'draft',
    readOnly: false,
    input: updateInvoiceDraftRequestSchema.extend({ id: invoiceId }),
    run: ({ id, ...body }, api) =>
      single(api, { method: 'PUT', path: `/invoices/${segment(id)}`, body }),
  }),
  defineTool({
    name: 'invoice_check',
    title: 'Check an invoice draft',
    description:
      'Checks a draft before finalizing: what blocks it, what needs to be acknowledged (e.g. the ' +
      'small-business limit), and the number it would get. Changes nothing.',
    scope: 'read',
    readOnly: true,
    input: z.object({ id: invoiceId }),
    run: (input, api) =>
      single(api, { method: 'GET', path: `/invoices/${segment(input.id)}/check` }),
  }),
  defineTool({
    name: 'invoice_finalize',
    title: 'Finalize an invoice (cannot be undone)',
    description:
      'Finalizes a draft: it gets its number and becomes a legally binding invoice. THIS CANNOT BE ' +
      'UNDONE – a finalized invoice can only be cancelled by a cancellation invoice. Run ' +
      'invoice_check first and ask the person to confirm. `revision` is the one the check saw.',
    scope: 'finalize',
    readOnly: false,
    destructive: true,
    input: finalizeInvoiceRequestSchema.extend({ id: invoiceId }),
    run: ({ id, ...body }, api) =>
      single(api, { method: 'POST', path: `/invoices/${segment(id)}/finalize`, body }),
  }),
  defineTool({
    name: 'invoice_send',
    title: 'Send an invoice by e-mail (cannot be undone)',
    description:
      'Sends a finalized invoice as a PDF attachment from the mailbox of the workspace. A SENT ' +
      'MAIL CANNOT BE TAKEN BACK. Show the person the recipients, the subject and the text and ' +
      'send only after they confirmed exactly that. `to` needs at least one address; every ' +
      'address only once over to, cc and bcc. Only the e-mail address stored at the contact ' +
      '(and the mailbox itself) is accepted: another address is refused with ' +
      'MAIL_RECIPIENT_NOT_ON_RECORD – the user then sends it in the app or stores the address ' +
      'at the contact first. The mail is queued; its state shows in the app.',
    scope: 'send',
    readOnly: false,
    destructive: true,
    input: z.object({
      id: invoiceId,
      to: z.array(z.string()).min(1).max(MAX_MAIL_RECIPIENTS),
      cc: z.array(z.string()).max(MAX_MAIL_RECIPIENTS).optional(),
      bcc: z.array(z.string()).max(MAX_MAIL_RECIPIENTS).optional(),
      subject: z.string().min(1).max(200).describe('One line'),
      body: z.string().max(20_000).describe('Plain text'),
    }),
    // The API checks addresses, subject and text again – the tool only shapes the call.
    run: ({ id, to, cc, bcc, subject, body }, api) =>
      single(api, {
        method: 'POST',
        path: '/delivery/messages',
        body: { entity: { type: 'invoice', id }, to, cc: cc ?? [], bcc: bcc ?? [], subject, body },
      }),
  }),
];
