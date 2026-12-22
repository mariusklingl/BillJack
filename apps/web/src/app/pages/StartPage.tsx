import { appText } from '../../i18n/app.ts';
import { DashboardPage } from '../../modules/dashboard/public.ts';
import { useDocumentTitle } from '../flow.tsx';

/** The start page is the overview (SCR-10) of the dashboard module. */
export function StartPage() {
  useDocumentTitle(appText('product'));
  return <DashboardPage />;
}
