// The web manifest of the allocation module: the workbench "Zuordnen", the work lists and the
// rules, a navigation entry and commands.
import { Link2, ListChecks, Sparkles } from 'lucide-react';
import { defineModule } from '../kernel/public.ts';
import { AllocationPage } from './AllocationPage.tsx';
import { allocationText } from './allocation.messages.ts';
import { RulesPage } from './RulesPage.tsx';
import { WorklistsPage } from './WorklistsPage.tsx';

export const allocationModule = defineModule({
  id: 'allocation',
  routes: [
    { path: '/allocation', component: AllocationPage, title: allocationText('title') },
    { path: '/allocation/lists', component: WorklistsPage, title: allocationText('listsTitle') },
    { path: '/allocation/rules', component: RulesPage, title: allocationText('rulesTitle') },
  ],
  navigation: [
    {
      id: 'allocation',
      label: allocationText('title'),
      icon: Link2,
      href: '/allocation',
      match: '/allocation',
      order: 40,
      section: 'documents',
    },
  ],
  commands: [
    {
      id: 'allocation-go',
      title: allocationText('goToCommand'),
      group: 'goTo',
      icon: Link2,
      keywords: allocationText('goToCommandKeywords').split(' '),
      run: ({ navigate }) => {
        navigate('/allocation');
      },
    },
    {
      id: 'allocation-lists',
      title: allocationText('listsCommand'),
      group: 'goTo',
      icon: ListChecks,
      keywords: ['ohne beleg', 'unbezahlt', 'offen'],
      run: ({ navigate }) => {
        navigate('/allocation/lists');
      },
    },
    {
      id: 'allocation-rules',
      title: allocationText('rulesCommand'),
      group: 'goTo',
      icon: Sparkles,
      keywords: ['regel', 'automatisch'],
      run: ({ navigate }) => {
        navigate('/allocation/rules');
      },
    },
  ],
});
