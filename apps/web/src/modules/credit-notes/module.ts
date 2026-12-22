// The web manifest of the corrections module: the list and the page of a
// correction. Cancelling and correcting start on the page of an invoice (`public.ts`).
import { FileMinus2 } from 'lucide-react';
import { defineModule } from '../kernel/public.ts';
import { CorrectionDetailPage } from './CorrectionDetailPage.tsx';
import { CorrectionsPage } from './CorrectionsPage.tsx';
import { correctionText } from './corrections.messages.ts';

export const creditNotesModule = defineModule({
  id: 'corrections',
  routes: [
    { path: '/corrections', component: CorrectionsPage, title: correctionText('listTitle') },
    {
      path: '/corrections/$correctionId',
      component: CorrectionDetailPage,
      title: correctionText('listTitle'),
    },
  ],
  navigation: [
    {
      id: 'corrections',
      label: correctionText('listTitle'),
      icon: FileMinus2,
      href: '/corrections',
      match: '/corrections',
      // Right below "Rechnungen" (20) and before "Kontakte" (30).
      order: 50,
      section: 'sales',
    },
  ],
  commands: [
    {
      id: 'corrections-go',
      title: correctionText('toCorrectionsCommand'),
      group: 'goTo',
      icon: FileMinus2,
      keywords: ['korrektur', 'storno', 'stornorechnung', 'rechnungskorrektur'],
      run: ({ navigate }) => {
        navigate('/corrections');
      },
    },
  ],
});
