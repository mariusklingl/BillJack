import { defineModule } from '../../kernel/index.ts';
import { defaultDeps, type InvoicesDeps } from './deps.ts';
import { invoiceRoutes } from './routes.ts';
import { draftInvoiceItems, overdueInvoiceItems, turnoverLimitWorkItems } from './work-items.ts';
import { invoicesExportSource } from './export-source.ts';

/** The module with its renderer; tests pass one that fails (R-NUM-02). */
export function createInvoicesModule(deps: InvoicesDeps = defaultDeps) {
  return defineModule({
    exportSources: [invoicesExportSource],
    name: 'invoices',
    routes: invoiceRoutes(deps),
    workItems: [overdueInvoiceItems, draftInvoiceItems, turnoverLimitWorkItems],
  });
}

export const invoicesModule = createInvoicesModule();
