// Composes the HTTP application: kernel pipeline + kernel routes + every module of the registry
// (src/modules/index.ts) under /api/v1/<module>. Knows no module internals.
import { composeApp, type HttpConfig } from './kernel/app-factory.ts';
import { modules } from './modules/index.ts';

export type AppConfig = HttpConfig;

export function createApp(config: AppConfig) {
  return composeApp(config, modules);
}

/** Type of the API for the typed client (`hono/client`) in apps/web – includes every module. */
export type AppType = ReturnType<typeof createApp>;
