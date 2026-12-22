// The tables of the kernel that belong in the export (the modules name their own): the stored
// files (without where the bytes lie), the number ranges and the audit log.
import { schema } from '@billjack/db';
import { defineExportSource } from '../../kernel/index.ts';

export const kernelExportSource = defineExportSource({
  key: 'kernel',
  tables: [
    { name: 'files', table: schema.files, omit: ['storage_key'] },
    { name: 'number_sequences', table: schema.numberSequences, orderBy: ['type'] },
    { name: 'audit_log', table: schema.auditLog },
  ],
});

/** The kernel table the archive's files come from. */
export const FILES_TABLE = 'files';
