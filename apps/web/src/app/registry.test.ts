import { Home } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { defineModule } from '../modules/kernel/public.ts';
import { buildRegistry } from './registry.ts';

const Page = () => null;
const demo = defineModule({
  id: 'demo',
  routes: [
    { path: '/demo', component: Page, title: 'Demo' },
    { path: '/demo/new', component: Page, title: 'Neu', permission: 'write' },
  ],
  navigation: [
    { id: 'b', label: 'B', icon: Home, href: '/demo', order: 2, section: 'sales' },
    {
      id: 'a',
      label: 'A',
      icon: Home,
      href: '/demo/new',
      order: 1,
      section: 'sales',
      permission: 'write',
    },
    {
      id: 'm',
      label: 'M',
      icon: Home,
      href: '/demo/team',
      order: 1,
      section: 'manage',
      permission: 'manage',
    },
  ],
  commands: [
    {
      id: 'c',
      title: 'C',
      group: 'actions',
      icon: Home,
      permission: 'write',
      run: () => undefined,
    },
    { id: 'd', title: 'D', group: 'goTo', icon: Home, run: () => undefined },
  ],
});

describe('buildRegistry', () => {
  it('owner and member see write entries; owner also sees manage entries', () => {
    const owner = buildRegistry([demo], 'owner');
    expect(owner.navigation.map((item) => item.id)).toEqual(['a', 'b', 'm']);
    expect(owner.commands.map((command) => command.id)).toEqual(['c', 'd']);
    const member = buildRegistry([demo], 'member');
    expect(member.navigation.map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('role "Lesen" sees no write or manage entries', () => {
    const readonly = buildRegistry([demo], 'readonly');
    expect(readonly.navigation.map((item) => item.id)).toEqual(['b']);
    expect(readonly.commands.map((command) => command.id)).toEqual(['d']);
    expect(readonly.routes.map((route) => route.path)).toEqual(['/demo']);
  });

  it('orders the navigation by group first, then by the sort key of the module', () => {
    const entry = (id: string, section: 'overview' | 'sales' | 'taxes' | 'manage', order: number) =>
      ({ id, label: id, icon: Home, href: `/${id}`, order, section }) as const;
    const mixed = defineModule({
      id: 'mixed',
      navigation: [
        entry('settings', 'manage', 1),
        entry('euer', 'taxes', 10),
        entry('invoices', 'sales', 20),
        entry('offers', 'sales', 10),
        entry('work', 'overview', 5),
      ],
    });
    expect(buildRegistry([mixed], 'owner').navigation.map((item) => item.id)).toEqual([
      'work',
      'offers',
      'invoices',
      'euer',
      'settings',
    ]);
  });

  it('shows only entries without permission when there is no role', () => {
    expect(buildRegistry([demo], null).navigation.map((item) => item.id)).toEqual(['b']);
  });
});
