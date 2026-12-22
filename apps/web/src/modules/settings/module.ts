// The settings module: company, tax status, number ranges and the change log (1.1a); text
// templates, letterhead, units and members (1.1b).
import { Settings } from 'lucide-react';
import { defineModule } from '../kernel/public.ts';
import { ApiAccessPage } from './api/ApiAccessPage.tsx';
import { CompanyPage } from './pages/CompanyPage.tsx';
import { ChangesPage } from './pages/ChangesPage.tsx';
import { LayoutPage } from './pages/LayoutPage.tsx';
import { AiSettingsPage } from './ai/AiSettingsPage.tsx';
import { InboxSettingsPage } from './mail/InboxSettingsPage.tsx';
import { MailSettingsPage } from './mail/MailSettingsPage.tsx';
import { MembersPage } from './pages/MembersPage.tsx';
import { NumberSequencesPage } from './pages/NumberSequencesPage.tsx';
import { TaxStatusPage } from './pages/TaxStatusPage.tsx';
import { TextTemplatesPage } from './pages/TextTemplatesPage.tsx';
import { UnitsPage } from './pages/UnitsPage.tsx';
import { settingsText } from './settings.messages.ts';

export const settingsModule = defineModule({
  id: 'settings',
  routes: [
    { path: '/settings/company', component: CompanyPage, title: settingsText('sectionCompany') },
    {
      path: '/settings/tax-status',
      component: TaxStatusPage,
      title: settingsText('sectionTaxStatus'),
    },
    {
      path: '/settings/number-sequences',
      component: NumberSequencesPage,
      title: settingsText('sectionNumbering'),
    },
    {
      path: '/settings/text-templates',
      component: TextTemplatesPage,
      title: settingsText('sectionTemplates'),
    },
    { path: '/settings/layout', component: LayoutPage, title: settingsText('sectionLayout') },
    {
      path: '/settings/members',
      component: MembersPage,
      title: settingsText('sectionMembers'),
      permission: 'manage',
    },
    { path: '/settings/units', component: UnitsPage, title: settingsText('sectionUnits') },
    {
      path: '/settings/mail',
      component: MailSettingsPage,
      title: settingsText('sectionMail'),
      permission: 'manage',
    },
    {
      path: '/settings/inbox',
      component: InboxSettingsPage,
      title: settingsText('sectionInbox'),
      permission: 'manage',
    },
    { path: '/settings/api', component: ApiAccessPage, title: settingsText('sectionApi') },
    {
      path: '/settings/ai',
      component: AiSettingsPage,
      title: settingsText('sectionAi'),
      permission: 'manage',
    },
    {
      path: '/settings/changes',
      component: ChangesPage,
      title: settingsText('sectionChanges'),
      permission: 'manage',
    },
  ],
  navigation: [
    {
      id: 'settings',
      label: settingsText('navSettings'),
      icon: Settings,
      href: '/settings/company',
      match: '/settings',
      order: 50,
      section: 'manage',
    },
  ],
  commands: [
    {
      id: 'settings-company',
      title: settingsText('commandCompany'),
      group: 'goTo',
      icon: Settings,
      keywords: ['firma', 'logo', 'bank', 'einstellungen'],
      run: ({ navigate }) => {
        navigate('/settings/company');
      },
    },
    {
      id: 'settings-tax-status',
      title: settingsText('commandTaxStatus'),
      group: 'goTo',
      icon: Settings,
      keywords: ['kleinunternehmer', 'umsatzsteuer', 'einstellungen'],
      run: ({ navigate }) => {
        navigate('/settings/tax-status');
      },
    },
    {
      id: 'settings-number-sequences',
      title: settingsText('commandNumbering'),
      group: 'goTo',
      icon: Settings,
      keywords: ['rechnungsnummer', 'format', 'einstellungen'],
      run: ({ navigate }) => {
        navigate('/settings/number-sequences');
      },
    },
    {
      id: 'settings-text-templates',
      title: settingsText('commandTemplates'),
      group: 'goTo',
      icon: Settings,
      keywords: ['vorlage', 'kopftext', 'fußtext', 'mail', 'einstellungen'],
      run: ({ navigate }) => {
        navigate('/settings/text-templates');
      },
    },
    {
      id: 'settings-layout',
      title: settingsText('commandLayout'),
      group: 'goTo',
      icon: Settings,
      keywords: ['briefpapier', 'logo', 'farbe', 'fußzeile', 'einstellungen'],
      run: ({ navigate }) => {
        navigate('/settings/layout');
      },
    },
    {
      id: 'settings-members',
      title: settingsText('commandMembers'),
      group: 'goTo',
      icon: Settings,
      keywords: ['einladen', 'rolle', 'team', 'einstellungen'],
      permission: 'manage',
      run: ({ navigate }) => {
        navigate('/settings/members');
      },
    },
    {
      id: 'settings-units',
      title: settingsText('commandUnits'),
      group: 'goTo',
      icon: Settings,
      keywords: ['stück', 'stunden', 'einheit', 'einstellungen'],
      run: ({ navigate }) => {
        navigate('/settings/units');
      },
    },
    {
      id: 'settings-mail',
      title: settingsText('commandMail'),
      group: 'goTo',
      icon: Settings,
      keywords: ['e-mail', 'smtp', 'imap', 'postfach', 'versand', 'einstellungen'],
      permission: 'manage',
      run: ({ navigate }) => {
        navigate('/settings/mail');
      },
    },
    {
      id: 'settings-ai',
      title: settingsText('commandAi'),
      group: 'goTo',
      icon: Settings,
      keywords: ['ki', 'ai', 'claude', 'belegerkennung', 'schlüssel', 'einstellungen'],
      permission: 'manage',
      run: ({ navigate }) => {
        navigate('/settings/ai');
      },
    },
    {
      id: 'settings-api',
      title: settingsText('commandApi'),
      group: 'goTo',
      icon: Settings,
      keywords: ['api', 'token', 'webhook', 'mcp', 'integration', 'ki', 'claude', 'einstellungen'],
      run: ({ navigate }) => {
        navigate('/settings/api');
      },
    },
    {
      id: 'settings-changes',
      title: settingsText('commandChanges'),
      group: 'goTo',
      icon: Settings,
      keywords: ['protokoll', 'historie', 'einstellungen'],
      permission: 'manage',
      run: ({ navigate }) => {
        navigate('/settings/changes');
      },
    },
  ],
});
