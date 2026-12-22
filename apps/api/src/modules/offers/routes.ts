// `/api/v1/offers` – validation and service calls only. Fixed paths come before `/:id`.
// Token scopes: reading `read`, drafts and "In Rechnung umwandeln" `draft`,
// finalizing and the customer's decision `finalize`. Sending goes through `/delivery` (`send`).
import {
  convertOfferResponseSchema,
  createOfferDraftRequestSchema,
  finalizeOfferRequestSchema,
  idSchema,
  offerCheckResponseSchema,
  offerListQuerySchema,
  offerListResponseSchema,
  offerPdfQuerySchema,
  offerSchema,
  offerSummaryQuerySchema,
  offerSummarySchema,
  updateOfferDraftRequestSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import { access, validate, type AppEnv } from '../../kernel/index.ts';
import { convertOffer } from './convert.ts';
import type { OffersDeps } from './deps.ts';
import { listOffers, offerSummary } from './list.ts';
import { offerPdfResponse } from './pdf.ts';
import {
  checkDraft,
  createDraft,
  decideOffer,
  discardDraft,
  finalizeOffer,
  requireOffer,
  reviseOffer,
  updateDraft,
} from './service.ts';

const idParam = z.object({ id: idSchema });

const read = access({ kind: 'workspace', permission: 'read', token: 'read' });
const write = access({ kind: 'workspace', permission: 'write', token: 'draft' });
const finalize = access({ kind: 'workspace', permission: 'write', token: 'finalize' });

export function offerRoutes(deps: OffersDeps) {
  return new Hono<AppEnv>()
    .get('/', read, validate('query', offerListQuerySchema), async (c) =>
      c.json(offerListResponseSchema.parse(await listOffers(c.get('ctx'), c.req.valid('query')))),
    )
    .get('/summary', read, validate('query', offerSummaryQuerySchema), async (c) =>
      c.json(offerSummarySchema.parse(await offerSummary(c.get('ctx'), c.req.valid('query')))),
    )
    .post('/', write, validate('json', createOfferDraftRequestSchema), async (c) =>
      c.json(
        offerSchema.parse(await createDraft(c.get('ctx'), c.req.valid('json').contactId)),
        201,
      ),
    )
    .get('/:id', read, validate('param', idParam), async (c) =>
      c.json(offerSchema.parse(await requireOffer(c.get('ctx'), c.req.valid('param').id))),
    )
    .put(
      '/:id',
      write,
      validate('param', idParam),
      validate('json', updateOfferDraftRequestSchema),
      async (c) => {
        const { revision, content } = c.req.valid('json');
        const offer = await updateDraft(c.get('ctx'), c.req.valid('param').id, revision, content);
        return c.json(offerSchema.parse(offer));
      },
    )
    .delete('/:id', write, validate('param', idParam), async (c) => {
      await discardDraft(c.get('ctx'), c.req.valid('param').id);
      return c.body(null, 204);
    })
    .get('/:id/check', read, validate('param', idParam), async (c) =>
      c.json(
        offerCheckResponseSchema.parse(await checkDraft(c.get('ctx'), c.req.valid('param').id)),
      ),
    )
    .post(
      '/:id/finalize',
      finalize,
      validate('param', idParam),
      validate('json', finalizeOfferRequestSchema),
      async (c) => {
        const offer = await finalizeOffer(
          c.get('ctx'),
          deps,
          c.req.valid('param').id,
          c.req.valid('json').revision,
        );
        return c.json(offerSchema.parse(offer));
      },
    )
    .post('/:id/accept', finalize, validate('param', idParam), async (c) =>
      c.json(
        offerSchema.parse(await decideOffer(c.get('ctx'), c.req.valid('param').id, 'accepted')),
      ),
    )
    .post('/:id/reject', finalize, validate('param', idParam), async (c) =>
      c.json(
        offerSchema.parse(await decideOffer(c.get('ctx'), c.req.valid('param').id, 'rejected')),
      ),
    )
    .post('/:id/revise', write, validate('param', idParam), async (c) => {
      const { offer, created } = await reviseOffer(c.get('ctx'), c.req.valid('param').id);
      return c.json(offerSchema.parse(offer), created ? 201 : 200);
    })
    .post('/:id/convert', write, validate('param', idParam), async (c) => {
      const result = await convertOffer(c.get('ctx'), c.req.valid('param').id);
      return c.json(convertOfferResponseSchema.parse(result), result.created ? 201 : 200);
    })
    .get(
      '/:id/pdf',
      read,
      validate('param', idParam),
      validate('query', offerPdfQuerySchema),
      async (c) =>
        offerPdfResponse(
          c.get('ctx'),
          deps,
          c.req.valid('param').id,
          c.req.valid('query').download === '1',
        ),
    );
}
