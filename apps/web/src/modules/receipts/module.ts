// The web manifest of the receipts module: pages, navigation entry and commands.
import { FilePlus2, FileUp, Receipt } from 'lucide-react';
import { defineModule } from '../kernel/public.ts';
import { NewReceiptPage } from './NewReceiptPage.tsx';
import { ReceiptPage } from './ReceiptPage.tsx';
import { ReceiptsPage } from './ReceiptsPage.tsx';
import { receiptText } from './receipts.messages.ts';
import { requestUpload } from './upload-request.ts';

export const receiptsModule = defineModule({
  id: 'receipts',
  routes: [
    { path: '/receipts', component: ReceiptsPage, title: receiptText('listTitle') },
    { path: '/receipts/new', component: NewReceiptPage, title: receiptText('captureCommand') },
    { path: '/receipts/$receiptId', component: ReceiptPage, title: receiptText('listTitle') },
  ],
  navigation: [
    {
      id: 'receipts',
      label: receiptText('listTitle'),
      icon: Receipt,
      href: '/receipts',
      // Stays current on the editor and the detail page.
      match: '/receipts',
      order: 10,
      section: 'documents',
    },
  ],
  commands: [
    {
      id: 'receipts-upload',
      title: receiptText('uploadCommand'),
      group: 'actions',
      icon: FileUp,
      shortcut: 'U',
      keywords: receiptText('captureCommandKeywords').split(' '),
      permission: 'write',
      run: ({ navigate }) => {
        requestUpload();
        navigate('/receipts');
      },
    },
    {
      id: 'receipts-create',
      title: receiptText('captureCommand'),
      group: 'actions',
      icon: FilePlus2,
      keywords: receiptText('captureCommandKeywords').split(' '),
      permission: 'write',
      run: ({ navigate }) => {
        navigate('/receipts/new');
      },
    },
    {
      id: 'receipts-go',
      title: receiptText('toReceiptsCommand'),
      group: 'goTo',
      icon: Receipt,
      keywords: ['belege', 'beleg', 'ausgaben', 'einnahmen', 'quittungen'],
      run: ({ navigate }) => {
        navigate('/receipts');
      },
    },
  ],
});
