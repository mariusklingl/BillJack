// The web manifest of the recurring invoices: pages, navigation entry and commands.
import { CalendarPlus, Repeat } from 'lucide-react';
import { defineModule } from '../kernel/public.ts';
import { RecurringDetailPage } from './RecurringDetailPage.tsx';
import { RecurringEditorPage } from './RecurringEditorPage.tsx';
import { RecurringListPage } from './RecurringListPage.tsx';
import { recurringText } from './recurring.messages.ts';

export const recurringModule = defineModule({
  id: 'recurring',
  routes: [
    { path: '/recurring', component: RecurringListPage, title: recurringText('listTitle') },
    { path: '/recurring/new', component: RecurringEditorPage, title: recurringText('newTitle') },
    {
      path: '/recurring/$templateId',
      component: RecurringDetailPage,
      title: recurringText('listTitle'),
    },
    {
      path: '/recurring/$templateId/edit',
      component: RecurringEditorPage,
      title: recurringText('editTitle'),
    },
  ],
  navigation: [
    {
      id: 'recurring',
      label: recurringText('navLabel'),
      icon: Repeat,
      href: '/recurring',
      match: '/recurring',
      order: 30,
      section: 'sales',
    },
  ],
  commands: [
    {
      id: 'recurring-create',
      title: recurringText('create'),
      group: 'actions',
      icon: CalendarPlus,
      keywords: recurringText('newCommandKeywords').split(' '),
      permission: 'write',
      run: ({ navigate }) => {
        navigate('/recurring/new');
      },
    },
    {
      id: 'recurring-go',
      title: recurringText('toListCommand'),
      group: 'goTo',
      icon: Repeat,
      keywords: ['abos', 'abo', 'wiederkehrend', 'serienrechnung'],
      run: ({ navigate }) => {
        navigate('/recurring');
      },
    },
  ],
});
