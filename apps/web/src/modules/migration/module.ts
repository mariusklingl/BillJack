// The web manifest of the data takeover: the settings page "Datenübernahme".
import { PackageOpen } from 'lucide-react';
import { defineModule } from '../kernel/public.ts';
import { migrationText } from './migration.messages.ts';
import { MigrationPage } from './MigrationPage.tsx';

export const migrationModule = defineModule({
  id: 'migration',
  routes: [
    { path: '/settings/migration', component: MigrationPage, title: migrationText('pageTitle') },
  ],
  commands: [
    {
      id: 'migration-go',
      title: migrationText('commandTitle'),
      group: 'goTo',
      icon: PackageOpen,
      keywords: ['import', 'datenübernahme', 'umzug', 'sevdesk', 'csv', 'einstellungen'],
      run: ({ navigate }) => {
        navigate('/settings/migration');
      },
    },
  ],
});
