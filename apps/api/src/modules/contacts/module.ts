import { defineModule } from '../../kernel/index.ts';
import { contactRoutes } from './routes.ts';
import { contactsExportSource } from './export-source.ts';

export const contactsModule = defineModule({
  name: 'contacts',
  routes: contactRoutes,
  exportSources: [contactsExportSource],
});
