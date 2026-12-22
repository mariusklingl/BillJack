// The job of the export module: `export.build` builds one archive. The job runs in the worker,
// reads the sources the modules registered and stores the ZIP as a file of the workspace.
import { idSchema } from '@billjack/contracts';
import { z } from 'zod';
import type { ExportSource, WorkspaceJob } from '../../kernel/index.ts';
import { runExport } from './service.ts';

const dataSchema = z.object({ jobId: idSchema });
export type BuildExportData = z.infer<typeof dataSchema>;

/** `sources` is asked for when the job runs: the module list is complete by then. */
export function createBuildExportJob(
  sources: () => readonly ExportSource[],
): WorkspaceJob<BuildExportData> {
  return {
    name: 'export.build',
    scope: 'workspace',
    schema: dataSchema,
    // A failed build is recorded on the job; trying again would only repeat it.
    retryLimit: 0,
    handle: (ctx, data) => runExport(ctx, data.jobId, sources()),
  };
}
