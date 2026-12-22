// The job of the assets module: every night `assets.book_depreciation` books what is due of every
// asset for the years that are over and still open (R-AFA-02) – the depreciation of a year is
// there before anyone can close it. Running it twice changes nothing: it books only differences
// between schedule and bookings, under the lock of the asset rows.
import { z } from 'zod';
import type { WorkspaceJob } from '../../kernel/index.ts';
import { bookPastYears } from './service.ts';

/** 02:23 every day, Europe/Berlin. */
export const BOOK_DEPRECIATION_CRON = '23 2 * * *';

export const bookDepreciationJob: WorkspaceJob<Record<string, never>> = {
  name: 'assets.book_depreciation',
  scope: 'workspace',
  schema: z.object({}).strict(),
  cron: BOOK_DEPRECIATION_CRON,
  retryLimit: 3,
  handle: async (ctx) => {
    await bookPastYears(ctx);
  },
};
