// What this module hands to the export: its tables, without anything secret.
import { schema } from '@billjack/db';
import { defineExportSource } from '../../kernel/index.ts';

export const deliveryExportSource = defineExportSource({
  key: 'delivery',
  tables: [
    {
      name: 'mail_accounts',
      table: schema.mailAccounts,
      omit: [
        'smtp_username',
        'smtp_secret_enc',
        'smtp_key_version',
        'imap_username',
        'imap_secret_enc',
        'imap_key_version',
      ],
    },
    { name: 'mail_messages', table: schema.mailMessages, files: ['attachment_file_id'] },
  ],
});
