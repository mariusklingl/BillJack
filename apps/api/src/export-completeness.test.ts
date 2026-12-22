// SET-12: the full export is complete. Every table that belongs to a workspace is either handed
// to the export by its module (`exportSources` in the manifest) or listed here with the reason
// why it stays inside. A new table fails this test until one of the two is decided.
import { schema } from '@billjack/db';
import { getTableColumns, getTableName, is } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { exportSourcesOf } from './kernel/index.ts';
import { exportedSources } from './modules/index.ts';

/** Tables with a workspace that never leave the system, each with its reason. */
const KEPT_INSIDE: Readonly<Record<string, string>> = {
  api_tokens: 'credentials (hashes of API tokens)',
  workspace_invitations: 'credentials (hashes of invitation links)',
  workspace_members:
    'accounts are not business records; people appear by their ID in the audit log',
  security_events: 'security log with personal data of the members (sign-ins, addresses)',
  digest_settings: 'personal notification settings of each member',
  digest_runs: 'personal: when which member got a brief',
  audit_chain_heads: 'derived: the newest hash of the audit log, which is exported',
  search_documents: 'derived: the search index, rebuilt from the exported tables',
  outbox_events: 'technical queue of events; what happened is in the audit log',
  event_deliveries: 'technical queue of event handlers',
  webhook_deliveries: 'technical queue of outgoing webhooks',
  idempotency_keys: 'technical: repeated requests',
  inbound_folder_cursors: 'technical: reading position in a mail folder',
  export_jobs: 'technical: the exports themselves',
};

const workspaceTables = (Object.values(schema) as unknown[])
  .filter((value): value is PgTable => is(value, PgTable))
  .filter((table) =>
    Object.values(getTableColumns(table)).some((column) => column.name === 'workspace_id'),
  )
  .map((table) => getTableName(table))
  .sort();

describe('the full export covers every table of a workspace', () => {
  const exported = new Set(
    exportedSources().flatMap((source) => source.tables.map((entry) => getTableName(entry.table))),
  );

  it('SET-12: every table is exported or kept inside for a stated reason', () => {
    const undecided = workspaceTables.filter(
      (name) => !exported.has(name) && KEPT_INSIDE[name] === undefined,
    );
    expect(undecided).toEqual([]);
  });

  it('SET-12: nothing is both exported and kept inside, and no reason is left over', () => {
    for (const name of Object.keys(KEPT_INSIDE)) {
      expect(exported.has(name), name).toBe(false);
      expect(workspaceTables, name).toContain(name);
    }
  });

  it('uses the same register as the export module', () => {
    expect(exportSourcesOf([]).length).toBe(0);
    expect(exportedSources().length).toBeGreaterThan(10);
  });
});
