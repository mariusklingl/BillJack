// The web manifest of the reports module: EÜR, ELSTER help and year-end – pages, navigation
// entry and commands.
import { CalendarCheck, FileSpreadsheet, Scale } from 'lucide-react';
import { defineModule } from '../kernel/public.ts';
import { ElsterPage } from './ElsterPage.tsx';
import { EuerPage } from './EuerPage.tsx';
import { reportText } from './reports.messages.ts';
import { YearEndPage } from './YearEndPage.tsx';

export const reportsModule = defineModule({
  id: 'reports',
  routes: [
    { path: '/reports/euer', component: EuerPage, title: reportText('euerTitle') },
    { path: '/reports/elster', component: ElsterPage, title: reportText('elsterTitle') },
    { path: '/reports/year-end', component: YearEndPage, title: reportText('yearEndTitle') },
  ],
  navigation: [
    {
      id: 'reports',
      label: reportText('euerTitle'),
      icon: Scale,
      href: '/reports/euer',
      match: '/reports',
      order: 10,
      section: 'taxes',
    },
  ],
  commands: [
    {
      id: 'reports-euer',
      title: reportText('toEuerCommand'),
      group: 'goTo',
      icon: Scale,
      keywords: ['eür', 'euer', 'gewinn', 'einnahmenüberschussrechnung', 'auswertung'],
      run: ({ navigate }) => {
        navigate('/reports/euer');
      },
    },
    {
      id: 'reports-elster',
      title: reportText('toElsterCommand'),
      group: 'goTo',
      icon: FileSpreadsheet,
      keywords: ['elster', 'steuererklärung', 'anlage eür', 'übertragen'],
      run: ({ navigate }) => {
        navigate('/reports/elster');
      },
    },
    {
      id: 'reports-year-end',
      title: reportText('toYearEndCommand'),
      group: 'goTo',
      icon: CalendarCheck,
      keywords: ['jahresabschluss', 'abschließen', 'sperren', 'prüfliste'],
      run: ({ navigate }) => {
        navigate('/reports/year-end');
      },
    },
  ],
});
