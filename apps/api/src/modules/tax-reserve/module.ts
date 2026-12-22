// Tax-reserve module: the user's own reserve rate, the prepayment notices she
// entered, the figures of the card "Rücklage" and the prepayment dates on the worklist.
import { defineModule } from '../../kernel/index.ts';
import { taxReserveRoutes } from './routes.ts';
import { prepaymentItemSource } from './work-items.ts';
import { taxReserveExportSource } from './export-source.ts';

export const taxReserveModule = defineModule({
  exportSources: [taxReserveExportSource],
  name: 'tax-reserve',
  routes: taxReserveRoutes,
  workItems: [prepaymentItemSource],
});
