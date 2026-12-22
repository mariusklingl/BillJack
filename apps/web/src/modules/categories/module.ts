// The web manifest of the categories module: the settings page "Kategorien". The picker for
// other modules is exported from `public.ts`.
import { Tags } from 'lucide-react';
import { defineModule } from '../kernel/public.ts';
import { categoryText } from './categories.messages.ts';
import { CategoriesPage } from './pages/CategoriesPage.tsx';

export const categoriesModule = defineModule({
  id: 'categories',
  routes: [
    { path: '/settings/categories', component: CategoriesPage, title: categoryText('pageTitle') },
  ],
  commands: [
    {
      id: 'categories-go',
      title: categoryText('commandCategories'),
      group: 'goTo',
      icon: Tags,
      keywords: ['kategorien', 'euer', 'buchungskategorie', 'einstellungen'],
      run: ({ navigate }) => {
        navigate('/settings/categories');
      },
    },
  ],
});
