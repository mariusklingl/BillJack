// The web manifest of the tax reserve: the settings page "Steuer". The card
// "Rücklage" for the overview is exported from `public.ts`.
import { PiggyBank } from 'lucide-react';
import { defineModule } from '../kernel/public.ts';
import { taxReserveText } from './tax-reserve.messages.ts';
import { TaxSettingsPage } from './TaxSettingsPage.tsx';

export const taxReserveModule = defineModule({
  id: 'tax-reserve',
  routes: [
    { path: '/settings/tax', component: TaxSettingsPage, title: taxReserveText('pageTitle') },
  ],
  commands: [
    {
      id: 'tax-reserve-go',
      title: taxReserveText('commandTitle'),
      group: 'goTo',
      icon: PiggyBank,
      keywords: ['steuer', 'rücklage', 'vorauszahlung', 'bescheid', 'einstellungen'],
      run: ({ navigate }) => {
        navigate('/settings/tax');
      },
    },
  ],
});
