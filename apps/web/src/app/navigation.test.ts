// The sidebar as the modules build it: which entry stands in which group, in which order.
import { describe, expect, it } from 'vitest';
import { NAV_SECTIONS, type NavSection } from '../modules/kernel/public.ts';
import { webModules } from './module-list.ts';
import { buildRegistry } from './registry.ts';

describe('the navigation of the app', () => {
  it('groups the pages by what they are for', () => {
    const groups = new Map<NavSection, string[]>(NAV_SECTIONS.map((section) => [section, []]));
    for (const item of buildRegistry(webModules, 'owner').navigation) {
      groups.get(item.section)?.push(item.label);
    }
    expect(Object.fromEntries(groups)).toEqual({
      overview: ['Zu erledigen'],
      sales: ['Angebote', 'Rechnungen', 'Abos', 'Mahnwesen', 'Korrekturen'],
      documents: ['Belege', 'Eingang', 'Bank', 'Zuordnen'],
      taxes: ['EÜR', 'Anlagen'],
      masterData: ['Kontakte', 'Produkte'],
      manage: ['Einstellungen', 'Benachrichtigungen', 'Verlauf'],
    });
  });

  it('keeps the groups together: the list is ordered group by group', () => {
    const sections = buildRegistry(webModules, 'owner').navigation.map((item) => item.section);
    expect(sections).toEqual(
      [...sections].sort((a, b) => NAV_SECTIONS.indexOf(a) - NAV_SECTIONS.indexOf(b)),
    );
  });
});
