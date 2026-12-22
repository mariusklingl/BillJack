// `/api/v1/ai` – validation and service calls only. The settings hold the provider key: reading
// and changing them needs `manage` (owners). Reading the state of a receipt needs `read`; reading
// a receipt, deciding suggestions and drafting texts need `write`. No route is open to API tokens:
// every call costs money and sends data out.
import {
  acceptAiSuggestionRequestSchema,
  aiConnectionTestResponseSchema,
  aiDecisionResponseSchema,
  aiReceiptStateSchema,
  aiSettingsSchema,
  aiTextDraftRequestSchema,
  aiTextDraftResponseSchema,
  idSchema,
  saveAiSettingsRequestSchema,
  setAiKeyRequestSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import { access, validate, type AppEnv } from '../../kernel/index.ts';
import { acceptSuggestion, rejectSuggestion } from './decisions.ts';
import type { AiDeps } from './deps.ts';
import { receiptState, requestExtraction } from './extraction.ts';
import { getSettings, removeKey, saveSettings, setKey, testConnection } from './settings.ts';
import { draftText } from './text-drafts.ts';

const idParam = z.object({ id: idSchema });

const read = access({ kind: 'workspace', permission: 'read' });
const write = access({ kind: 'workspace', permission: 'write' });
const manage = access({ kind: 'workspace', permission: 'manage' });
// Setting or removing the provider's key needs a fresh check of password and second factor.
const manageConfirmed = access({ kind: 'workspace', permission: 'manage', reauth: true });

export function aiRoutes(deps: AiDeps) {
  return new Hono<AppEnv>()
    .get('/settings', manage, async (c) =>
      c.json(aiSettingsSchema.parse(await getSettings(c.get('ctx')))),
    )
    .put('/settings', manage, validate('json', saveAiSettingsRequestSchema), async (c) =>
      c.json(aiSettingsSchema.parse(await saveSettings(c.get('ctx'), deps, c.req.valid('json')))),
    )
    .put('/settings/key', manageConfirmed, validate('json', setAiKeyRequestSchema), async (c) =>
      c.json(aiSettingsSchema.parse(await setKey(c.get('ctx'), c.req.valid('json').apiKey))),
    )
    .delete('/settings/key', manageConfirmed, async (c) =>
      c.json(aiSettingsSchema.parse(await removeKey(c.get('ctx')))),
    )
    .post('/settings/test', manage, async (c) =>
      c.json(aiConnectionTestResponseSchema.parse(await testConnection(c.get('ctx'), deps))),
    )
    .get('/receipts/:id', read, validate('param', idParam), async (c) =>
      c.json(aiReceiptStateSchema.parse(await receiptState(c.get('ctx'), c.req.valid('param').id))),
    )
    .post('/receipts/:id/extract', write, validate('param', idParam), async (c) =>
      c.json(
        aiReceiptStateSchema.parse(await requestExtraction(c.get('ctx'), c.req.valid('param').id)),
        202,
      ),
    )
    .post(
      '/suggestions/:id/accept',
      write,
      validate('param', idParam),
      validate('json', acceptAiSuggestionRequestSchema),
      async (c) =>
        c.json(
          aiDecisionResponseSchema.parse(
            await acceptSuggestion(
              c.get('ctx'),
              c.req.valid('param').id,
              c.req.valid('json').revision,
            ),
          ),
        ),
    )
    .post('/suggestions/:id/reject', write, validate('param', idParam), async (c) =>
      c.json(
        aiDecisionResponseSchema.parse(
          await rejectSuggestion(c.get('ctx'), c.req.valid('param').id),
        ),
      ),
    )
    .post('/text-drafts', write, validate('json', aiTextDraftRequestSchema), async (c) =>
      c.json(
        aiTextDraftResponseSchema.parse(await draftText(c.get('ctx'), deps, c.req.valid('json'))),
      ),
    );
}
