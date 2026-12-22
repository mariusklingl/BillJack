// Export module (SET-12): the full export as a ZIP of CSV, JSON and files with
// a manifest, and the export of one year for the tax adviser.
import { defineModule, type ExportSource } from '../../kernel/index.ts';
import { createBuildExportJob } from './jobs.ts';
import { exportRoutes } from './routes.ts';

/**
 * `sources` are the export sources of all modules (`exportSourcesOf(modules)` in
 * `modules/index.ts`): this module imports none of them. They are asked for when a job runs, not
 * when the module is built.
 */
export function createExportModule(sources: () => readonly ExportSource[]) {
  const build = createBuildExportJob(sources);
  return defineModule({ name: 'export', routes: exportRoutes(build), jobs: [build] });
}
