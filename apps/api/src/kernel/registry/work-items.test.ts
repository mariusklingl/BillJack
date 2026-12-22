import { describe, expect, it } from 'vitest';
import { defineModule, defineWorkItems, workItemSources } from './registry.ts';

const load = () => Promise.resolve([]);

describe('defineWorkItems', () => {
  it('fills in the label (the key) and the permission (read)', () => {
    const source = defineWorkItems({ key: 'invoices.overdue', load });
    expect(source).toMatchObject({
      key: 'invoices.overdue',
      label: 'invoices.overdue',
      permission: 'read',
    });
  });

  it('keeps what the module says', () => {
    const source = defineWorkItems({
      key: 'credit-notes.unpaid_refunds',
      label: 'Offene Erstattungen',
      permission: 'write',
      load,
    });
    expect(source).toMatchObject({ label: 'Offene Erstattungen', permission: 'write' });
  });

  it('refuses a key that is not <module>.<purpose>', () => {
    for (const key of ['overdue', 'Invoices.overdue', 'invoices.', 'invoices.over due', '.x']) {
      expect(() => defineWorkItems({ key, load }), key).toThrow(/Invalid work item source/);
    }
  });
});

describe('workItemSources', () => {
  const a = defineWorkItems({ key: 'a.first', load });
  const b = defineWorkItems({ key: 'b.second', load });

  it('collects the sources of every module in the order of the modules', () => {
    const modules = [
      defineModule({ name: 'a', workItems: [a] }),
      defineModule({ name: 'quiet' }),
      defineModule({ name: 'b', workItems: [b] }),
    ];
    expect(workItemSources(modules).map((source) => source.key)).toEqual(['a.first', 'b.second']);
  });

  it('fails the start-up when a key is announced twice', () => {
    const modules = [
      defineModule({ name: 'a', workItems: [a] }),
      defineModule({ name: 'again', workItems: [a] }),
    ];
    expect(() => workItemSources(modules)).toThrow(
      'Work item source "a.first" is registered twice',
    );
  });
});
