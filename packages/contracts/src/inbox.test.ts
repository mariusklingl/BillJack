import { describe, expect, it } from 'vitest';
import { inboxItemListQuerySchema, saveInboxSettingsRequestSchema } from './inbox.ts';

describe('inbox settings', () => {
  const valid = { enabled: true, folders: ['INBOX', 'Rechnungen'], intervalMinutes: 15 };

  it('accepts folders, the switch and a known interval', () => {
    expect(saveInboxSettingsRequestSchema.parse({ ...valid, folders: [' INBOX '] })).toEqual({
      ...valid,
      folders: ['INBOX'],
    });
  });

  it('refuses no folder, too many, the same twice, control characters and odd intervals', () => {
    for (const input of [
      { ...valid, folders: [] },
      { ...valid, folders: ['a', 'b', 'c', 'd', 'e', 'f'] },
      { ...valid, folders: ['INBOX', 'INBOX'] },
      { ...valid, folders: ['IN\nBOX'] },
      { ...valid, intervalMinutes: 7 },
    ]) {
      expect(saveInboxSettingsRequestSchema.safeParse(input).success).toBe(false);
    }
  });

  it('lists the open items by default', () => {
    expect(inboxItemListQuerySchema.parse({})).toEqual({ view: 'open', limit: 50 });
  });
});
