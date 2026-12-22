// The web manifest of the offers: pages, navigation entry and commands.
import { FileSignature, FileText } from 'lucide-react';
import { defineModule } from '../kernel/public.ts';
import { NewOfferPage } from './NewOfferPage.tsx';
import { OfferDetailPage } from './OfferDetailPage.tsx';
import { OfferEditorPage } from './OfferEditorPage.tsx';
import { OffersPage } from './OffersPage.tsx';
import { offerText } from './offers.messages.ts';

export const offersModule = defineModule({
  id: 'offers',
  routes: [
    { path: '/offers', component: OffersPage, title: offerText('listTitle') },
    { path: '/offers/new', component: NewOfferPage, title: offerText('create') },
    { path: '/offers/$offerId', component: OfferDetailPage, title: offerText('listTitle') },
    { path: '/offers/$offerId/edit', component: OfferEditorPage, title: offerText('listTitle') },
  ],
  navigation: [
    {
      id: 'offers',
      label: offerText('listTitle'),
      icon: FileSignature,
      href: '/offers',
      match: '/offers',
      order: 10,
      section: 'sales',
    },
  ],
  commands: [
    {
      id: 'offers-create',
      title: offerText('create'),
      group: 'actions',
      icon: FileText,
      keywords: offerText('newCommandKeywords').split(' '),
      permission: 'write',
      run: ({ navigate }) => {
        navigate('/offers/new');
      },
    },
    {
      id: 'offers-go',
      title: offerText('toListCommand'),
      group: 'goTo',
      icon: FileSignature,
      keywords: ['angebote', 'angebot', 'offerte'],
      run: ({ navigate }) => {
        navigate('/offers');
      },
    },
  ],
});
