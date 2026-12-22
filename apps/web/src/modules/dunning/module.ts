// The web manifest of dunning: the worklist, the levels in the settings, navigation and commands.
import { BellRing } from 'lucide-react';
import { defineModule } from '../kernel/public.ts';
import { dunningText } from './dunning.messages.ts';
import { DunningPage } from './DunningPage.tsx';
import { DunningSettingsPage } from './DunningSettingsPage.tsx';

export const dunningModule = defineModule({
  id: 'dunning',
  routes: [
    { path: '/dunning', component: DunningPage, title: dunningText('pageTitle') },
    {
      path: '/settings/dunning',
      component: DunningSettingsPage,
      title: dunningText('settingsTitle'),
    },
  ],
  navigation: [
    {
      id: 'dunning',
      label: dunningText('pageTitle'),
      icon: BellRing,
      href: '/dunning',
      match: '/dunning',
      order: 40,
      section: 'sales',
    },
  ],
  commands: [
    {
      id: 'dunning-go',
      title: dunningText('toPageCommand'),
      group: 'goTo',
      icon: BellRing,
      keywords: ['mahnung', 'mahnen', 'zahlungserinnerung', 'überfällig', 'mahnwesen'],
      run: ({ navigate }) => {
        navigate('/dunning');
      },
    },
  ],
});
