// The web manifest of the catalog module: pages, navigation entry and commands.
import { FilePlus2, Package } from 'lucide-react';
import { defineModule } from '../kernel/public.ts';
import { catalogText } from './catalog.messages.ts';
import { NewProductPage, ProductsPage } from './ProductsPage.tsx';

export const catalogModule = defineModule({
  id: 'catalog',
  routes: [
    { path: '/products', component: ProductsPage, title: catalogText('listTitle') },
    {
      path: '/products/new',
      component: NewProductPage,
      title: catalogText('create'),
      permission: 'write',
    },
  ],
  navigation: [
    {
      id: 'products',
      label: catalogText('listTitle'),
      icon: Package,
      href: '/products',
      order: 20,
      section: 'masterData',
    },
  ],
  commands: [
    {
      id: 'products-create',
      title: catalogText('create'),
      group: 'actions',
      icon: FilePlus2,
      keywords: ['neu', 'anlegen', 'leistung', 'artikel', 'dienstleistung'],
      permission: 'write',
      run: ({ navigate }) => {
        navigate('/products/new');
      },
    },
    {
      id: 'products-go',
      title: catalogText('toProductsCommand'),
      group: 'goTo',
      icon: Package,
      keywords: ['produkte', 'leistungen', 'artikel', 'katalog'],
      run: ({ navigate }) => {
        navigate('/products');
      },
    },
  ],
});
