// The web manifest of the weekly brief: one page, Profil › Benachrichtigungen. The profile page
// of the shell has no extension point yet, so the page has its own route and entry (the shell is
// not touched).
import { Bell } from 'lucide-react';
import { defineModule } from '../kernel/public.ts';
import { digestText } from './digest.messages.ts';
import { NotificationsPage } from './NotificationsPage.tsx';

export const digestModule = defineModule({
  id: 'digest',
  routes: [
    { path: '/profile/notifications', component: NotificationsPage, title: digestText('title') },
  ],
  navigation: [
    {
      id: 'digest',
      label: digestText('navLabel'),
      icon: Bell,
      href: '/profile/notifications',
      match: '/profile/notifications',
      order: 90,
      section: 'manage',
    },
  ],
  commands: [
    {
      id: 'digest-notifications',
      title: digestText('toPageCommand'),
      group: 'goTo',
      icon: Bell,
      keywords: digestText('commandKeywords').split(' '),
      run: ({ navigate }) => {
        navigate('/profile/notifications');
      },
    },
  ],
});
