// `/api/v1/digest` – the setting of the signed-in person and the probe mail. Everything needs
// a session and a workspace, nothing is reachable with an API token (the setting is personal).
// The role "Lesen" may switch on the brief for themselves: it shows what they see anyway.
import {
  digestProbeResponseSchema,
  digestSettingsInputSchema,
  digestSettingsSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { access, validate, type AppEnv, type WorkItemSource } from '../../kernel/index.ts';
import { getSettings, saveSettings, sendProbe } from './settings.ts';

const own = access({ kind: 'workspace', permission: 'read' });

export function digestRoutes(sources: () => readonly WorkItemSource[]) {
  return new Hono<AppEnv>()
    .get('/settings', own, async (c) =>
      c.json(digestSettingsSchema.parse(await getSettings(c.get('ctx')))),
    )
    .put('/settings', own, validate('json', digestSettingsInputSchema), async (c) =>
      c.json(digestSettingsSchema.parse(await saveSettings(c.get('ctx'), c.req.valid('json')))),
    )
    .post('/probe', own, async (c) =>
      c.json(digestProbeResponseSchema.parse(await sendProbe(c.get('ctx'), sources()))),
    );
}
