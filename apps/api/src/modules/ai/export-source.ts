// What this module hands to the export: its tables, without anything secret.
import { schema } from '@billjack/db';
import { defineExportSource } from '../../kernel/index.ts';

export const aiExportSource = defineExportSource({
  key: 'ai',
  tables: [
    {
      name: 'ai_settings',
      table: schema.aiSettings,
      omit: ['api_key_enc', 'api_key_key_version', 'api_key_last4'],
    },
    // What was asked of a model (counts and outcome, never the content) and what it proposed –
    // so it stays traceable where the values of a receipt came from.
    { name: 'ai_calls', table: schema.aiCalls },
    { name: 'ai_suggestions', table: schema.aiSuggestions },
  ],
});
