// The web manifest of the banking module: pages, navigation entry and commands.
import { Landmark, PenLine, Upload } from 'lucide-react';
import { defineModule } from '../kernel/public.ts';
import { BankPage, RecordTransactionPage } from './BankPage.tsx';
import { bankText } from './bank.messages.ts';
import { ImportHistoryPage } from './ImportHistoryPage.tsx';
import { ImportPage } from './ImportPage.tsx';

export const bankingModule = defineModule({
  id: 'bank',
  routes: [
    { path: '/bank', component: BankPage, title: bankText('listTitle') },
    {
      path: '/bank/import',
      component: ImportPage,
      title: bankText('importTitle'),
      permission: 'write',
    },
    { path: '/bank/imports', component: ImportHistoryPage, title: bankText('historyTitle') },
    {
      path: '/bank/record',
      component: RecordTransactionPage,
      title: bankText('recordTransaction'),
      permission: 'write',
    },
  ],
  navigation: [
    {
      id: 'bank',
      label: bankText('listTitle'),
      icon: Landmark,
      href: '/bank',
      match: '/bank',
      order: 30,
      section: 'documents',
    },
  ],
  commands: [
    {
      id: 'bank-import',
      title: bankText('importCsv'),
      group: 'actions',
      icon: Upload,
      keywords: ['kontoauszug', 'umsätze', 'csv', 'import'],
      permission: 'write',
      run: ({ navigate }) => {
        navigate('/bank/import');
      },
    },
    {
      id: 'bank-record',
      title: bankText('recordTransaction'),
      group: 'actions',
      icon: PenLine,
      keywords: ['barkasse', 'buchung', 'bar', 'einlage'],
      permission: 'write',
      run: ({ navigate }) => {
        navigate('/bank/record');
      },
    },
    {
      id: 'bank-go',
      title: bankText('toBankCommand'),
      group: 'goTo',
      icon: Landmark,
      keywords: ['bank', 'konto', 'umsätze', 'bewegungen'],
      run: ({ navigate }) => {
        navigate('/bank');
      },
    },
  ],
});
