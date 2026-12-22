import { kernelEvents } from '@billjack/contracts';
import type { EventHandler } from '../../../kernel/index.ts';
import { ensureDefaults } from './service.ts';

/** A new workspace starts with the units and the default texts. */
export const seedDefaultsHandler: EventHandler<typeof kernelEvents.WorkspaceCreated> = {
  name: 'settings.seed_defaults',
  event: kernelEvents.WorkspaceCreated,
  handle: (ctx) => ensureDefaults(ctx),
};
