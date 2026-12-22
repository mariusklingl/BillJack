// The web manifest of the contacts module: pages, navigation entry and commands.
import { FilePlus2, Users } from 'lucide-react';
import { defineModule } from '../kernel/public.ts';
import { ContactDetailPage } from './ContactDetailPage.tsx';
import { ContactsPage, NewContactPage } from './ContactsPage.tsx';
import { contactText } from './contacts.messages.ts';

export const contactsModule = defineModule({
  id: 'contacts',
  routes: [
    { path: '/contacts', component: ContactsPage, title: contactText('listTitle') },
    {
      path: '/contacts/new',
      component: NewContactPage,
      title: contactText('create'),
      permission: 'write',
    },
    {
      path: '/contacts/$contactId',
      component: ContactDetailPage,
      title: contactText('listTitle'),
    },
  ],
  navigation: [
    {
      id: 'contacts',
      label: contactText('listTitle'),
      icon: Users,
      href: '/contacts',
      order: 10,
      section: 'masterData',
    },
  ],
  commands: [
    {
      id: 'contacts-create',
      title: contactText('create'),
      group: 'actions',
      icon: FilePlus2,
      shortcut: 'N',
      keywords: ['neu', 'anlegen', 'kunde', 'lieferant'],
      permission: 'write',
      run: ({ navigate }) => {
        navigate('/contacts/new');
      },
    },
    {
      id: 'contacts-go',
      title: contactText('toContactsCommand'),
      group: 'goTo',
      icon: Users,
      keywords: ['kontakte', 'kunden', 'lieferanten'],
      run: ({ navigate }) => {
        navigate('/contacts');
      },
    },
  ],
});
