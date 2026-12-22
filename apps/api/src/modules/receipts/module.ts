import { defineModule } from '../../kernel/index.ts';
import { receiptRoutes } from './routes.ts';
import { receiptsExportSource } from './export-source.ts';

export const receiptsModule = defineModule({
  name: 'receipts',
  routes: receiptRoutes,
  exportSources: [receiptsExportSource],
});
