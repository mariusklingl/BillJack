// What this module hands to the export: its tables, without anything secret.
import { schema } from '@billjack/db';
import { defineExportSource } from '../../kernel/index.ts';

export const contactsExportSource = defineExportSource({
  key: 'contacts',
  tables: [
    { name: 'contacts', table: schema.contacts },
    { name: 'contact_addresses', table: schema.contactAddresses },
    { name: 'contact_channels', table: schema.contactChannels },
    { name: 'contact_bank_accounts', table: schema.contactBankAccounts },
  ],
});
