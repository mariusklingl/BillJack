import { defineModule, type WorkItemSource } from '../../kernel/index.ts';
import { digestRoutes } from './routes.ts';
import { createDigestJobs } from './send.ts';
import { failedDigestItems } from './work-items.ts';

/**
 * The brief into one's own mailbox. `sources` are the worklist sources of all modules – this one
 * included, so a brief that failed shows up in the next brief. They are asked for when needed,
 * not when the module is built (this module is one of the sources' owners).
 */
export function createDigestModule(sources: () => readonly WorkItemSource[]) {
  const jobs = createDigestJobs(sources);
  return defineModule({
    name: 'digest',
    routes: digestRoutes(sources),
    jobs: [jobs.plan, jobs.send],
    workItems: [failedDigestItems],
  });
}
