import { kernelEvents } from '@billjack/contracts';
import { defineModule, type EventHandler } from '../../kernel/index.ts';
import { ensureSystemAccounts } from './accounts.ts';
import { registerYearEndHint } from '../reports/public.ts';
import { yearEndHintCount } from './coverage.ts';
import { bankRoutes } from './routes.ts';
import { bankingExportSource } from './export-source.ts';
import { coverageItemSource } from './work-items.ts';

// Stretches without a bank statement show up in the year-end check as a hint (R-BANK-07) – the
// reports module offers the place, banking registers once, when the module is loaded.
registerYearEndHint({ name: 'bank.coverage', code: 'bank_coverage', count: yearEndHintCount });

// A new workspace gets „Barkasse“ and „Privat bezahlt“ through its `workspace.created` event.
const seedSystemAccounts: EventHandler<typeof kernelEvents.WorkspaceCreated> = {
  name: 'bank.seed_system_accounts',
  event: kernelEvents.WorkspaceCreated,
  handle: async (ctx) => {
    await ensureSystemAccounts(ctx);
  },
};

export const bankingModule = defineModule({
  name: 'bank',
  routes: bankRoutes,
  handlers: [seedSystemAccounts],
  workItems: [coverageItemSource],
  exportSources: [bankingExportSource],
});
