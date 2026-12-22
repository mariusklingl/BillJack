// `/api/v1/corrections` – validation and service calls only. Reading needs `read`, everything
// else `write`. Fixed paths come before `/:id`, so `source` is never read as an ID.
import {
  cancelInvoiceRequestSchema,
  correctionCheckResponseSchema,
  correctionListQuerySchema,
  correctionListResponseSchema,
  correctionPdfQuerySchema,
  correctionSourceQuerySchema,
  correctionSourceSchema,
  createCorrectionDraftRequestSchema,
  finalizeCorrectionRequestSchema,
  idSchema,
  invoiceSchema,
  updateCorrectionDraftRequestSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import { access, validate, type AppEnv } from '../../kernel/index.ts';
import type { CreditNotesDeps } from './deps.ts';
import {
  cancelInvoice,
  checkDraft,
  correctionSource,
  createDraft,
  discardDraft,
  finalizeDraft,
  listCorrections,
  pdfResponse,
  requireCorrection,
  updateDraft,
} from './service.ts';

const idParam = z.object({ id: idSchema });

// Token scopes: reading `read`, drafts `draft`, cancelling an invoice and
// finalizing a correction `finalize`.
const read = access({ kind: 'workspace', permission: 'read', token: 'read' });
const write = access({ kind: 'workspace', permission: 'write', token: 'draft' });
const finalize = access({ kind: 'workspace', permission: 'write', token: 'finalize' });

export function correctionRoutes(deps: CreditNotesDeps) {
  return new Hono<AppEnv>()
    .get('/', read, validate('query', correctionListQuerySchema), async (c) =>
      c.json(
        correctionListResponseSchema.parse(
          await listCorrections(c.get('ctx'), c.req.valid('query')),
        ),
      ),
    )
    .get('/source', read, validate('query', correctionSourceQuerySchema), async (c) =>
      c.json(
        correctionSourceSchema.parse(
          await correctionSource(c.get('ctx'), c.req.valid('query').invoiceId),
        ),
      ),
    )
    .post('/cancel', finalize, validate('json', cancelInvoiceRequestSchema), async (c) =>
      c.json(
        invoiceSchema.parse(await cancelInvoice(c.get('ctx'), deps, c.req.valid('json'))),
        201,
      ),
    )
    .post('/', write, validate('json', createCorrectionDraftRequestSchema), async (c) =>
      c.json(
        invoiceSchema.parse(await createDraft(c.get('ctx'), c.req.valid('json').invoiceId)),
        201,
      ),
    )
    .get('/:id', read, validate('param', idParam), async (c) =>
      c.json(invoiceSchema.parse(await requireCorrection(c.get('ctx'), c.req.valid('param').id))),
    )
    .put(
      '/:id',
      write,
      validate('param', idParam),
      validate('json', updateCorrectionDraftRequestSchema),
      async (c) => {
        const { revision, content } = c.req.valid('json');
        const correction = await updateDraft(
          c.get('ctx'),
          c.req.valid('param').id,
          revision,
          content,
        );
        return c.json(invoiceSchema.parse(correction));
      },
    )
    .delete('/:id', write, validate('param', idParam), async (c) => {
      await discardDraft(c.get('ctx'), c.req.valid('param').id);
      return c.body(null, 204);
    })
    .get('/:id/check', read, validate('param', idParam), async (c) =>
      c.json(
        correctionCheckResponseSchema.parse(
          await checkDraft(c.get('ctx'), c.req.valid('param').id),
        ),
      ),
    )
    .post(
      '/:id/finalize',
      finalize,
      validate('param', idParam),
      validate('json', finalizeCorrectionRequestSchema),
      async (c) => {
        const correction = await finalizeDraft(
          c.get('ctx'),
          deps,
          c.req.valid('param').id,
          c.req.valid('json').revision,
        );
        return c.json(invoiceSchema.parse(correction));
      },
    )
    .get(
      '/:id/pdf',
      read,
      validate('param', idParam),
      validate('query', correctionPdfQuerySchema),
      async (c) =>
        pdfResponse(
          c.get('ctx'),
          deps,
          c.req.valid('param').id,
          c.req.valid('query').download === '1',
        ),
    );
}
