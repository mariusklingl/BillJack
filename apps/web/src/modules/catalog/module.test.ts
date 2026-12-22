import { describe, expect, it } from 'vitest';
import { catalogModule } from './module.ts';

describe('catalog module manifest', () => {
  it('adds the navigation entry in the master data group and the two pages', () => {
    expect(catalogModule.navigation.map((item) => [item.label, item.section, item.href])).toEqual([
      ['Produkte', 'masterData', '/products'],
    ]);
    expect(catalogModule.routes.map((route) => route.path)).toEqual(['/products', '/products/new']);
  });

  it('lets a read-only member read, but not create: the page and the command need `write`', () => {
    const permissions = Object.fromEntries(
      catalogModule.routes.map((route) => [
        route.path,
        'permission' in route ? route.permission : null,
      ]),
    );
    expect(permissions).toEqual({ '/products': null, '/products/new': 'write' });
    const commands = Object.fromEntries(
      catalogModule.commands.map((command) => [
        command.title,
        'permission' in command ? command.permission : null,
      ]),
    );
    expect(commands).toEqual({ 'Produkt anlegen': 'write', 'Zu Produkten': null });
  });

  it('sends the commands to the right pages', () => {
    const visited: string[] = [];
    for (const command of catalogModule.commands) {
      command.run({ navigate: (href) => visited.push(href) });
    }
    expect(visited).toEqual(['/products/new', '/products']);
  });
});
