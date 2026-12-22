import { defineModule } from '../../kernel/index.ts';
import { productRoutes } from './routes.ts';
import { productsExportSource } from './export-source.ts';

// The module is called `products` because its name is the URL segment (`/api/v1/products`);
// the folder keeps the name of the architecture plan.
export const catalogModule = defineModule({
  name: 'products',
  routes: productRoutes,
  exportSources: [productsExportSource],
});
