// `/api/v1/allocation` – validation and service calls only. Reading needs `read`, everything that
// writes `write`. Fixed paths come before `/:id`. Reading never writes: suggestions are computed
// by `POST /suggestions/refresh` and by the import handler.
import {
  allocateRequestSchema,
  allocationListQuerySchema,
  allocationListResponseSchema,
  allocationResultSchema,
  allocationRuleSchema,
  allocationSchema,
  candidateListResponseSchema,
  candidateQuerySchema,
  closeRestRequestSchema,
  confirmSuggestionsRequestSchema,
  confirmSuggestionsResponseSchema,
  directBookingRequestSchema,
  idSchema,
  periodLockListResponseSchema,
  refreshSuggestionsRequestSchema,
  refreshSuggestionsResponseSchema,
  reverseAllocationRequestSchema,
  ruleDraftResponseSchema,
  ruleInputSchema,
  ruleListResponseSchema,
  suggestionListResponseSchema,
  suggestionSchema,
  unallocatedTransactionsResponseSchema,
  unpaidReceiptsResponseSchema,
  worklistQuerySchema,
  type AllocationListQuery,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import { access, validate, type AppEnv } from '../../kernel/index.ts';
import { allocate, bookDirect, closeRest, reverseAllocation } from './allocate.ts';
import {
  getAllocation,
  listAllocationsOfOwner,
  listYearLocks,
  unallocatedTransactions,
  unpaidReceipts,
  type AllocationOwner,
} from './ledger.ts';
import { archiveRule, createRule, getRule, listRules, ruleDraftFrom, updateRule } from './rules.ts';
import {
  confirmSuggestions,
  listSuggestions,
  refreshSuggestions,
  rejectSuggestion,
  searchCandidates,
} from './suggestions.ts';

const idParam = z.object({ id: idSchema });

const read = access({ kind: 'workspace', permission: 'read', token: 'read' });
// Booking – allocating, releasing, deciding suggestions – is open to tokens with the scope `bank`.
const book = access({ kind: 'workspace', permission: 'write', token: 'bank' });
// Rules are standing instructions that book on their own: never reachable with a token.
const write = access({ kind: 'workspace', permission: 'write' });

function ownerOf(query: AllocationListQuery): AllocationOwner {
  if (query.transactionId !== undefined) return { transactionId: query.transactionId };
  if (query.invoiceId !== undefined) return { invoiceId: query.invoiceId };
  return { receiptId: query.receiptId ?? '' };
}

export const allocationRoutes = new Hono<AppEnv>()
  // ── allocations ──
  .get('/allocations', read, validate('query', allocationListQuerySchema), async (c) =>
    c.json(
      allocationListResponseSchema.parse({
        items: await listAllocationsOfOwner(c.get('ctx'), ownerOf(c.req.valid('query'))),
      }),
    ),
  )
  .post('/allocations', book, validate('json', allocateRequestSchema), async (c) =>
    c.json(allocationResultSchema.parse(await allocate(c.get('ctx'), c.req.valid('json'))), 201),
  )
  .post('/allocations/direct', book, validate('json', directBookingRequestSchema), async (c) =>
    c.json(allocationResultSchema.parse(await bookDirect(c.get('ctx'), c.req.valid('json'))), 201),
  )
  .post('/allocations/close', book, validate('json', closeRestRequestSchema), async (c) =>
    c.json(allocationResultSchema.parse(await closeRest(c.get('ctx'), c.req.valid('json'))), 201),
  )
  .get('/allocations/:id', read, validate('param', idParam), async (c) =>
    c.json(allocationSchema.parse(await getAllocation(c.get('ctx'), c.req.valid('param').id))),
  )
  .post(
    '/allocations/:id/reverse',
    book,
    validate('param', idParam),
    validate('json', reverseAllocationRequestSchema),
    async (c) =>
      c.json(
        allocationResultSchema.parse(
          await reverseAllocation(c.get('ctx'), c.req.valid('param').id, c.req.valid('json')),
        ),
        201,
      ),
  )
  .get('/allocations/:id/rule-draft', read, validate('param', idParam), async (c) =>
    c.json(
      ruleDraftResponseSchema.parse(await ruleDraftFrom(c.get('ctx'), c.req.valid('param').id)),
    ),
  )
  // ── suggestions and search ──
  .get('/transactions/:id/suggestions', read, validate('param', idParam), async (c) =>
    c.json(
      suggestionListResponseSchema.parse({
        items: await listSuggestions(c.get('ctx'), c.req.valid('param').id),
      }),
    ),
  )
  .get('/candidates', read, validate('query', candidateQuerySchema), async (c) =>
    c.json(
      candidateListResponseSchema.parse({
        items: await searchCandidates(c.get('ctx'), c.req.valid('query')),
      }),
    ),
  )
  .post(
    '/suggestions/refresh',
    book,
    validate('json', refreshSuggestionsRequestSchema),
    async (c) =>
      c.json(
        refreshSuggestionsResponseSchema.parse(
          await refreshSuggestions(c.get('ctx'), c.req.valid('json').transactionIds),
        ),
      ),
  )
  .post(
    '/suggestions/confirm',
    book,
    validate('json', confirmSuggestionsRequestSchema),
    async (c) =>
      c.json(
        confirmSuggestionsResponseSchema.parse(
          await confirmSuggestions(c.get('ctx'), c.req.valid('json').suggestionIds),
        ),
      ),
  )
  .post('/suggestions/:id/reject', book, validate('param', idParam), async (c) =>
    c.json(suggestionSchema.parse(await rejectSuggestion(c.get('ctx'), c.req.valid('param').id))),
  )
  // ── rules ──
  .get('/rules', read, async (c) =>
    c.json(ruleListResponseSchema.parse({ items: await listRules(c.get('ctx')) })),
  )
  .post('/rules', write, validate('json', ruleInputSchema), async (c) =>
    c.json(allocationRuleSchema.parse(await createRule(c.get('ctx'), c.req.valid('json'))), 201),
  )
  .get('/rules/:id', read, validate('param', idParam), async (c) =>
    c.json(allocationRuleSchema.parse(await getRule(c.get('ctx'), c.req.valid('param').id))),
  )
  .put(
    '/rules/:id',
    write,
    validate('param', idParam),
    validate('json', ruleInputSchema),
    async (c) =>
      c.json(
        allocationRuleSchema.parse(
          await updateRule(c.get('ctx'), c.req.valid('param').id, c.req.valid('json')),
        ),
      ),
  )
  .delete('/rules/:id', write, validate('param', idParam), async (c) => {
    await archiveRule(c.get('ctx'), c.req.valid('param').id);
    return c.body(null, 204);
  })
  // ── work lists and year locks ──
  .get('/worklists/transactions', read, validate('query', worklistQuerySchema), async (c) =>
    c.json(
      unallocatedTransactionsResponseSchema.parse({
        items: await unallocatedTransactions(c.get('ctx'), c.req.valid('query')),
      }),
    ),
  )
  .get('/worklists/receipts', read, validate('query', worklistQuerySchema), async (c) =>
    c.json(
      unpaidReceiptsResponseSchema.parse({
        items: await unpaidReceipts(c.get('ctx'), c.req.valid('query')),
      }),
    ),
  )
  .get('/period-locks', read, async (c) =>
    c.json(periodLockListResponseSchema.parse({ items: await listYearLocks(c.get('ctx')) })),
  );
