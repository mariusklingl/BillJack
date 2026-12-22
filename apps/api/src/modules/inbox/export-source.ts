// What this module hands to the export: which folders are read, the mails that were seen (sender,
// subject, dates – never their text) and their attachments with the stored files. The reading
// positions of the folders are technical and stay inside; the mailbox's credentials belong to the
// delivery module and are never exported.
import { schema } from '@billjack/db';
import { defineExportSource } from '../../kernel/index.ts';

export const inboxExportSource = defineExportSource({
  key: 'inbox',
  tables: [
    { name: 'inbound_mailboxes', table: schema.inboundMailboxes },
    { name: 'inbound_messages', table: schema.inboundMessages },
    { name: 'inbound_attachments', table: schema.inboundAttachments, files: ['file_id'] },
  ],
});
