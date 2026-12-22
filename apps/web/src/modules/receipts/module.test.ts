import { describe, expect, it } from 'vitest';
import { receiptsModule } from './module.ts';

describe('receiptsModule', () => {
  it('declares the list, the creating route and the editor/detail page', () => {
    expect(receiptsModule.routes.map((route) => route.path)).toEqual([
      '/receipts',
      '/receipts/new',
      '/receipts/$receiptId',
    ]);
  });

  it('puts "Belege" in the navigation and keeps it current on the sub pages', () => {
    const [entry] = receiptsModule.navigation ?? [];
    expect(entry).toMatchObject({
      label: 'Belege',
      href: '/receipts',
      match: '/receipts',
      section: 'documents',
    });
  });

  it('offers "Beleg hochladen" and "Beleg erfassen" for writers and "Zu den Belegen" for all', () => {
    const upload = receiptsModule.commands?.find((command) => command.id === 'receipts-upload');
    const create = receiptsModule.commands?.find((command) => command.id === 'receipts-create');
    expect(upload).toMatchObject({ title: 'Beleg hochladen', permission: 'write' });
    expect(create).toMatchObject({ title: 'Beleg erfassen', permission: 'write' });
    const visited: string[] = [];
    create?.run({
      navigate: (to: string) => {
        visited.push(to);
      },
    });
    expect(visited).toEqual(['/receipts/new']);
    const go = receiptsModule.commands?.find((command) => command.title === 'Zu den Belegen');
    expect(go).toBeDefined();
    expect(go && 'permission' in go).toBe(false);
  });
});
