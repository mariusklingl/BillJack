import { defineModule } from '../../kernel/index.ts';
import { defaultDeps, type InboxDeps } from './deps.ts';
import { inboxExportSource } from './export-source.ts';
import { createFetchJob } from './fetch.ts';
import {
  draftAttachments,
  followDiscarded,
  followFinalized,
  followSkippedReading,
} from './handlers.ts';
import { inboxRoutes } from './routes.ts';
import { inboxWorkItems } from './work-items.ts';

/** The inbox with its mailbox reader; tests pass the in-memory IMAP stand-in. */
export function createInboxModule(deps: InboxDeps = defaultDeps) {
  return defineModule({
    name: 'inbox',
    routes: inboxRoutes,
    handlers: [draftAttachments, followFinalized, followDiscarded, followSkippedReading],
    jobs: [createFetchJob(deps)],
    workItems: [inboxWorkItems],
    exportSources: [inboxExportSource],
  });
}

export const inboxModule = createInboxModule();
