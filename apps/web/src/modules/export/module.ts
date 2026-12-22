// The web manifest of the export: the settings page "Export".
import { Archive } from 'lucide-react';
import { defineModule } from '../kernel/public.ts';
import { exportText } from './export.messages.ts';
import { ExportPage } from './ExportPage.tsx';

export const exportModule = defineModule({
  id: 'export',
  routes: [{ path: '/settings/export', component: ExportPage, title: exportText('pageTitle') }],
  commands: [
    {
      id: 'export-go',
      title: exportText('commandTitle'),
      group: 'goTo',
      icon: Archive,
      keywords: ['export', 'datensicherung', 'zip', 'steuerberatung', 'einstellungen'],
      run: ({ navigate }) => {
        navigate('/settings/export');
      },
    },
  ],
});
