// Migration module (MIG-01 … MIG-05): contacts and products from a CSV file
// with a column mapping, old invoices with their original PDF, start values of the number
// ranges, and the reconciliation of what was taken over.
import { defineModule } from '../../kernel/index.ts';
import { migrationExportSource } from './export-source.ts';
import { migrationRoutes } from './routes.ts';

export const migrationModule = defineModule({
  name: 'migration',
  routes: migrationRoutes,
  exportSources: [migrationExportSource],
});
