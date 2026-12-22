import { describe, expect, it } from 'vitest';
import { contactsModule } from './module.ts';

describe('contacts module manifest', () => {
  it('adds the navigation entry in the master data group and the three pages', () => {
    expect(contactsModule.navigation.map((item) => [item.label, item.section, item.href])).toEqual([
      ['Kontakte', 'masterData', '/contacts'],
    ]);
    expect(contactsModule.routes.map((route) => route.path)).toEqual([
      '/contacts',
      '/contacts/new',
      '/contacts/$contactId',
    ]);
  });

  it('lets a read-only member read, but not create: the page and the command need `write`', () => {
    const permissions = Object.fromEntries(
      contactsModule.routes.map((route) => [
        route.path,
        'permission' in route ? route.permission : null,
      ]),
    );
    expect(permissions).toEqual({
      '/contacts': null,
      '/contacts/new': 'write',
      '/contacts/$contactId': null,
    });
    const commands = Object.fromEntries(
      contactsModule.commands.map((command) => [
        command.title,
        'permission' in command ? command.permission : null,
      ]),
    );
    expect(commands).toEqual({ 'Kontakt anlegen': 'write', 'Zu Kontakten': null });
  });

  it('sends the commands to the right pages', () => {
    const visited: string[] = [];
    for (const command of contactsModule.commands) {
      command.run({ navigate: (href) => visited.push(href) });
    }
    expect(visited).toEqual(['/contacts/new', '/contacts']);
  });
});
