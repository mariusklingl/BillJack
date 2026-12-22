// The web manifest of the invoices module: pages, navigation entry and commands.
import { FilePlus2, ReceiptText } from 'lucide-react';
import { defineModule } from '../kernel/public.ts';
import { InvoiceDetailPage } from './InvoiceDetailPage.tsx';
import { InvoiceEditorPage } from './InvoiceEditorPage.tsx';
import { InvoicesPage } from './InvoicesPage.tsx';
import { NewInvoicePage } from './NewInvoicePage.tsx';
import { invoiceText } from './invoices.messages.ts';

export const invoicesModule = defineModule({
  id: 'invoices',
  routes: [
    { path: '/invoices', component: InvoicesPage, title: invoiceText('listTitle') },
    { path: '/invoices/new', component: NewInvoicePage, title: invoiceText('create') },
    {
      path: '/invoices/$invoiceId',
      component: InvoiceDetailPage,
      title: invoiceText('listTitle'),
    },
    {
      path: '/invoices/$invoiceId/edit',
      component: InvoiceEditorPage,
      title: invoiceText('listTitle'),
    },
  ],
  navigation: [
    {
      id: 'invoices',
      label: invoiceText('listTitle'),
      icon: ReceiptText,
      href: '/invoices',
      // Stays current on the editor and the detail page.
      match: '/invoices',
      order: 20,
      section: 'sales',
    },
  ],
  commands: [
    {
      id: 'invoices-create',
      title: invoiceText('create'),
      group: 'actions',
      icon: FilePlus2,
      shortcut: 'N',
      keywords: invoiceText('newCommandKeywords').split(' '),
      permission: 'write',
      run: ({ navigate }) => {
        navigate('/invoices/new');
      },
    },
    {
      id: 'invoices-go',
      title: invoiceText('toInvoicesCommand'),
      group: 'goTo',
      icon: ReceiptText,
      keywords: ['rechnungen', 'rechnung', 'kunden'],
      run: ({ navigate }) => {
        navigate('/invoices');
      },
    },
  ],
});
