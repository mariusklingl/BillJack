// `/api/v1/invoices` – validation and service calls only. Reading needs `read`, everything else
// `write`. Fixed paths come before `/:id`, so `summary` is never read as an ID.
import {
  createInvoiceDraftRequestSchema,
  eInvoiceSchema,
  eInvoiceStateSchema,
  finalizeInvoiceRequestSchema,
  idSchema,
  invoiceCheckResponseSchema,
  invoiceContactDefaultsQuerySchema,
  invoiceContactDefaultsSchema,
  invoiceEditorContextSchema,
  invoiceExportQuerySchema,
  invoiceListQuerySchema,
  invoiceListResponseSchema,
  invoicePdfQuerySchema,
  invoiceSchema,
  invoiceSummaryQuerySchema,
  invoiceSummaryResponseSchema,
  updateInvoiceDraftRequestSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import { access, validate, type AppEnv } from '../../kernel/index.ts';
import { checkDraft } from './check.ts';
import type { InvoicesDeps } from './deps.ts';
import { createEInvoice, eInvoiceState, eInvoiceXmlResponse } from './e-invoice.ts';
import { finalizeInvoice } from './finalize.ts';
import { exportInvoices, invoiceSummary, listInvoices } from './list.ts';
import { invoicePdfResponse } from './pdf.ts';
import {
  contactDefaults,
  createDraft,
  discardDraft,
  duplicateInvoice,
  editorContext,
  requireInvoice,
  updateDraft,
} from './service.ts';

const idParam = z.object({ id: idSchema });

// Token scopes: reading `read`, drafts `draft`, finalizing `finalize`; the CSV
// export stays with sessions.
const read = access({ kind: 'workspace', permission: 'read', token: 'read' });
const readSession = access({ kind: 'workspace', permission: 'read' });
const write = access({ kind: 'workspace', permission: 'write', token: 'draft' });
const finalize = access({ kind: 'workspace', permission: 'write', token: 'finalize' });

export function invoiceRoutes(deps: InvoicesDeps) {
  return (
    new Hono<AppEnv>()
      .get('/', read, validate('query', invoiceListQuerySchema), async (c) =>
        c.json(
          invoiceListResponseSchema.parse(await listInvoices(c.get('ctx'), c.req.valid('query'))),
        ),
      )
      .get('/summary', read, validate('query', invoiceSummaryQuerySchema), async (c) =>
        c.json(
          invoiceSummaryResponseSchema.parse(
            await invoiceSummary(c.get('ctx'), c.req.valid('query')),
          ),
        ),
      )
      .get('/export', readSession, validate('query', invoiceExportQuerySchema), async (c) =>
        exportInvoices(c.get('ctx'), c.req.valid('query')),
      )
      .get(
        '/contact-defaults',
        read,
        validate('query', invoiceContactDefaultsQuerySchema),
        async (c) =>
          c.json(
            invoiceContactDefaultsSchema.parse(
              await contactDefaults(c.get('ctx'), c.req.valid('query').contactId),
            ),
          ),
      )
      .get('/editor-context', read, async (c) =>
        c.json(invoiceEditorContextSchema.parse(await editorContext(c.get('ctx')))),
      )
      .post('/', write, validate('json', createInvoiceDraftRequestSchema), async (c) =>
        c.json(
          invoiceSchema.parse(await createDraft(c.get('ctx'), c.req.valid('json').contactId)),
          201,
        ),
      )
      .get('/:id', read, validate('param', idParam), async (c) =>
        c.json(invoiceSchema.parse(await requireInvoice(c.get('ctx'), c.req.valid('param').id))),
      )
      .put(
        '/:id',
        write,
        validate('param', idParam),
        validate('json', updateInvoiceDraftRequestSchema),
        async (c) => {
          const { revision, content } = c.req.valid('json');
          const invoice = await updateDraft(
            c.get('ctx'),
            c.req.valid('param').id,
            revision,
            content,
          );
          return c.json(invoiceSchema.parse(invoice));
        },
      )
      .delete('/:id', write, validate('param', idParam), async (c) => {
        await discardDraft(c.get('ctx'), c.req.valid('param').id);
        return c.body(null, 204);
      })
      .get('/:id/check', read, validate('param', idParam), async (c) =>
        c.json(
          invoiceCheckResponseSchema.parse(await checkDraft(c.get('ctx'), c.req.valid('param').id)),
        ),
      )
      .post(
        '/:id/finalize',
        finalize,
        validate('param', idParam),
        validate('json', finalizeInvoiceRequestSchema),
        async (c) => {
          const invoice = await finalizeInvoice(
            c.get('ctx'),
            deps,
            c.req.valid('param').id,
            c.req.valid('json'),
          );
          return c.json(invoiceSchema.parse(invoice));
        },
      )
      .post('/:id/duplicate', write, validate('param', idParam), async (c) =>
        c.json(
          invoiceSchema.parse(await duplicateInvoice(c.get('ctx'), c.req.valid('param').id)),
          201,
        ),
      )
      .get(
        '/:id/pdf',
        read,
        validate('param', idParam),
        validate('query', invoicePdfQuerySchema),
        async (c) =>
          invoicePdfResponse(
            c.get('ctx'),
            deps,
            c.req.valid('param').id,
            c.req.valid('query').download === '1',
          ),
      )
      // E-invoice (INV-20): written once on request (a frozen record, like
      // finalizing), then only read.
      .get('/:id/e-invoice', read, validate('param', idParam), async (c) =>
        c.json(
          eInvoiceStateSchema.parse(await eInvoiceState(c.get('ctx'), c.req.valid('param').id)),
        ),
      )
      .post('/:id/e-invoice', finalize, validate('param', idParam), async (c) => {
        const { eInvoice, created } = await createEInvoice(c.get('ctx'), c.req.valid('param').id);
        return c.json(eInvoiceSchema.parse(eInvoice), created ? 201 : 200);
      })
      .get('/:id/e-invoice/xml', read, validate('param', idParam), async (c) =>
        eInvoiceXmlResponse(c.get('ctx'), c.req.valid('param').id),
      )
  );
}
