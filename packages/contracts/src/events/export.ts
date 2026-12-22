import { z } from 'zod';
import { idSchema } from '../common.ts';
import { exportKindSchema } from '../export.ts';
import { defineEvent } from './define.ts';

// Events of the export module. Only IDs, kinds and counts.

export const ExportRequested = defineEvent(
  'export.requested',
  1,
  z.object({ jobId: idSchema, kind: exportKindSchema, year: z.number().int().nullable() }),
);

export const ExportFinished = defineEvent(
  'export.finished',
  1,
  z.object({
    jobId: idSchema,
    kind: exportKindSchema,
    tableCount: z.number().int(),
    rowCount: z.number().int(),
    fileCount: z.number().int(),
    sizeBytes: z.number().int(),
  }),
);

export const ExportFailed = defineEvent(
  'export.failed',
  1,
  z.object({ jobId: idSchema, kind: exportKindSchema }),
);

/** The archive was fetched through its one-time address. */
export const ExportDownloaded = defineEvent(
  'export.downloaded',
  1,
  z.object({ jobId: idSchema, kind: exportKindSchema }),
);
