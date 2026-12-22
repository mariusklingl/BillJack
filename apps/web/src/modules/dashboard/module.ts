// The web manifest of the dashboard module: the overview on `/` is mounted by the shell (its
// start page shows `DashboardPage`); this module adds the worklist and the history.
import { History, ListChecks, ListTodo } from 'lucide-react';
import { defineModule } from '../kernel/public.ts';
import { dashboardText } from './dashboard.messages.ts';
import { HistoryPage } from './HistoryPage.tsx';
import { WorkPage } from './WorkPage.tsx';

export const dashboardModule = defineModule({
  id: 'dashboard',
  routes: [
    { path: '/work', component: WorkPage, title: dashboardText('workTitle') },
    { path: '/history', component: HistoryPage, title: dashboardText('historyTitle') },
  ],
  navigation: [
    {
      id: 'work',
      label: dashboardText('navWork'),
      icon: ListTodo,
      href: '/work',
      order: 5,
      section: 'overview',
    },
    {
      id: 'history',
      label: dashboardText('navHistory'),
      icon: History,
      href: '/history',
      order: 90,
      section: 'manage',
    },
  ],
  commands: [
    {
      id: 'dashboard-overview',
      title: dashboardText('toOverviewCommand'),
      group: 'goTo',
      icon: ListChecks,
      keywords: ['übersicht', 'start', 'dashboard', 'kennzahlen'],
      run: ({ navigate }) => {
        navigate('/');
      },
    },
    {
      id: 'dashboard-work',
      title: dashboardText('toWorkCommand'),
      group: 'goTo',
      icon: ListTodo,
      keywords: ['erledigen', 'aufgaben', 'offen', 'todo'],
      run: ({ navigate }) => {
        navigate('/work');
      },
    },
    {
      id: 'dashboard-history',
      title: dashboardText('toHistoryCommand'),
      group: 'goTo',
      icon: History,
      keywords: ['verlauf', 'änderungen', 'protokoll', 'audit'],
      run: ({ navigate }) => {
        navigate('/history');
      },
    },
  ],
});
