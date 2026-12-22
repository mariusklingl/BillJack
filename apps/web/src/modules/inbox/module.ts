// The web manifest of the inbox: the list "Eingang" next to the receipts. Its
// settings page lives with the mailbox settings (`settings/mail`).
import { Inbox } from 'lucide-react';
import { defineModule } from '../kernel/public.ts';
import { InboxPage } from './InboxPage.tsx';
import { inboxText } from './inbox.messages.ts';

export const inboxModule = defineModule({
  id: 'inbox',
  routes: [{ path: '/receipts/inbox', component: InboxPage, title: inboxText('pageTitle') }],
  navigation: [
    {
      id: 'inbox',
      label: inboxText('navLabel'),
      icon: Inbox,
      href: '/receipts/inbox',
      match: '/receipts/inbox',
      // Right after "Belege".
      order: 20,
      section: 'documents',
    },
  ],
  commands: [
    {
      id: 'inbox-go',
      title: inboxText('toPageCommand'),
      group: 'goTo',
      icon: Inbox,
      keywords: ['eingang', 'posteingang', 'e-mail', 'anhang', 'e-rechnung', 'xrechnung'],
      run: ({ navigate }) => {
        navigate('/receipts/inbox');
      },
    },
  ],
});
