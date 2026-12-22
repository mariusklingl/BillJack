// The sub-navigation of the settings; the frame and the navigation read this list only. A
// settings page of another module (categories, dunning) gets its entry here and uses `SettingsFrame`.
import type { SettingsMessageKey } from './settings.messages.ts';

export type SettingsSection = {
  readonly id: string;
  /** Key of `settingsMessages`. */
  readonly label: SettingsMessageKey;
  readonly href: string;
  /** Without it every signed-in member sees the entry. */
  readonly permission?: 'read' | 'write' | 'manage';
  readonly order: number;
};

export const settingsSections: readonly SettingsSection[] = [
  { id: 'company', label: 'sectionCompany', href: '/settings/company', order: 10 },
  { id: 'tax-status', label: 'sectionTaxStatus', href: '/settings/tax-status', order: 20 },
  // The tax reserve and prepayments – a page of the tax-reserve module.
  { id: 'tax', label: 'sectionTax', href: '/settings/tax', order: 25 },
  {
    id: 'number-sequences',
    label: 'sectionNumbering',
    href: '/settings/number-sequences',
    order: 30,
  },
  { id: 'text-templates', label: 'sectionTemplates', href: '/settings/text-templates', order: 40 },
  { id: 'layout', label: 'sectionLayout', href: '/settings/layout', order: 50 },
  { id: 'dunning', label: 'sectionDunning', href: '/settings/dunning', order: 55 },
  { id: 'units', label: 'sectionUnits', href: '/settings/units', order: 60 },
  {
    id: 'members',
    label: 'sectionMembers',
    href: '/settings/members',
    permission: 'manage',
    order: 70,
  },
  { id: 'categories', label: 'sectionCategories', href: '/settings/categories', order: 65 },
  { id: 'mail', label: 'sectionMail', href: '/settings/mail', permission: 'manage', order: 75 },
  // Reading the mailbox into receipt drafts, a page of `settings/mail`.
  { id: 'inbox', label: 'sectionInbox', href: '/settings/inbox', permission: 'manage', order: 76 },
  { id: 'ai', label: 'sectionAi', href: '/settings/ai', permission: 'manage', order: 80 },
  { id: 'api', label: 'sectionApi', href: '/settings/api', order: 90 },
  // The export – a page of the export module; the full export is the owner's.
  { id: 'export', label: 'sectionExport', href: '/settings/export', order: 92 },
  // Taking over data – a page of the migration module.
  {
    id: 'migration',
    label: 'sectionMigration',
    href: '/settings/migration',
    permission: 'manage',
    order: 94,
  },
  {
    id: 'changes',
    label: 'sectionChanges',
    href: '/settings/changes',
    permission: 'manage',
    order: 90,
  },
];
