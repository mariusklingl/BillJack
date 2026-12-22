import { describe, expect, it } from 'vitest';
import { invoicesModule } from './module.ts';

describe('invoicesModule', () => {
  it('declares the three pages and the creating route', () => {
    expect(invoicesModule.routes.map((route) => route.path)).toEqual([
      '/invoices',
      '/invoices/new',
      '/invoices/$invoiceId',
      '/invoices/$invoiceId/edit',
    ]);
  });

  it('puts "Rechnungen" in the navigation and keeps it current on the sub pages', () => {
    const [entry] = invoicesModule.navigation ?? [];
    expect(entry).toMatchObject({ label: 'Rechnungen', href: '/invoices', match: '/invoices' });
  });

  it('offers "Neue Rechnung" (N, write) and "Zu den Rechnungen"', () => {
    const create = invoicesModule.commands?.find((command) => command.id === 'invoices-create');
    expect(create).toMatchObject({ title: 'Neue Rechnung', shortcut: 'N', permission: 'write' });
    const visited: string[] = [];
    create?.run({
      navigate: (to: string) => {
        visited.push(to);
      },
    });
    expect(visited).toEqual(['/invoices/new']);
    expect(invoicesModule.commands?.map((command) => command.title)).toContain('Zu den Rechnungen');
  });
});
