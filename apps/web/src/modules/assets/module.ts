// The web manifest of the fixed assets: register, detail, creating from a receipt item – pages,
// navigation entry and command.
import { Boxes } from 'lucide-react';
import { defineModule } from '../kernel/public.ts';
import { AssetPage } from './AssetPage.tsx';
import { AssetsPage } from './AssetsPage.tsx';
import { assetText } from './assets.messages.ts';
import { NewAssetPage } from './NewAssetPage.tsx';

export const assetsModule = defineModule({
  id: 'assets',
  routes: [
    { path: '/assets', component: AssetsPage, title: assetText('listTitle') },
    { path: '/assets/new', component: NewAssetPage, title: assetText('newTitle') },
    { path: '/assets/$assetId', component: AssetPage, title: assetText('listTitle') },
  ],
  navigation: [
    {
      id: 'assets',
      label: assetText('navLabel'),
      icon: Boxes,
      href: '/assets',
      match: '/assets',
      order: 20,
      section: 'taxes',
    },
  ],
  commands: [
    {
      id: 'assets-register',
      title: assetText('toListCommand'),
      group: 'goTo',
      icon: Boxes,
      keywords: ['anlagen', 'anlagevermögen', 'abschreibung', 'afa', 'anlageverzeichnis'],
      run: ({ navigate }) => {
        navigate('/assets');
      },
    },
  ],
});
