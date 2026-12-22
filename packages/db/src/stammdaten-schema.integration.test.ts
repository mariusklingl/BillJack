// Integration test against a real PostgreSQL (Testcontainers): the database-side guarantees
// of the master data tables (settings, contacts) – workspace isolation, append-only logs and
// the constraints the services rely on.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from './id.ts';
import { startTestDatabase, type TestDatabase } from './testing/index.ts';

let database: TestDatabase;
let app: pg.Client;

const workspaceA = uuidv7();
const workspaceB = uuidv7();

async function inWorkspace<T>(workspaceId: string, run: (client: pg.Client) => Promise<T>) {
  await app.query('begin');
  try {
    await app.query("select set_config('app.workspace_id', $1, true)", [workspaceId]);
    const result = await run(app);
    await app.query('commit');
    return result;
  } catch (error) {
    await app.query('rollback');
    throw error;
  }
}

const insertContact = (client: pg.Client, workspaceId: string, number: string | null) =>
  client.query<{ id: string }>(
    `insert into contacts (id, workspace_id, number, kind, organization_name, display_name)
     values ($1, $2, $3, 'organization', 'Bäckerei Sonnenkorn', 'Bäckerei Sonnenkorn')
     returning id`,
    [uuidv7(), workspaceId, number],
  );

beforeAll(async () => {
  database = await startTestDatabase();
  app = new pg.Client({ connectionString: database.appUrl });
  await app.connect();
  await app.query('insert into workspaces (id, name) values ($1, $2), ($3, $4)', [
    workspaceA,
    'Nordlicht Webstudio',
    workspaceB,
    'Petersen Ferienwohnung',
  ]);
}, 120_000);

afterAll(async () => {
  await app?.end();
  await database?.stop();
});

describe('every table with workspace data', () => {
  it('has row-level security switched on and a policy for the app role', async () => {
    const owner = new pg.Client({ connectionString: database.migratorUrl });
    await owner.connect();
    try {
      const { rows } = await owner.query<{
        table_name: string;
        secured: boolean;
        policies: number;
      }>(
        `select c.table_name,
                t.relrowsecurity as secured,
                (select count(*)::int from pg_policies p where p.tablename = c.table_name) as policies
           from information_schema.columns c
           join pg_class t on t.relname = c.table_name and t.relnamespace = 'public'::regnamespace
          where c.table_schema = 'public' and c.column_name = 'workspace_id'
          order by c.table_name`,
      );
      // Identity tables are reached before a workspace is known, and security events belong to
      // the instance (the workspace is optional there); the kernel guards both in code.
      const exempt = new Set([
        'workspace_members',
        'workspace_invitations',
        'sessions',
        'security_events',
      ]);
      const open = rows.filter(
        (row) => !exempt.has(row.table_name) && !(row.secured && row.policies > 0),
      );
      expect(open).toEqual([]);
      expect(rows.map((row) => row.table_name)).toEqual(
        expect.arrayContaining(['contacts', 'contact_addresses', 'company_profile', 'units']),
      );
    } finally {
      await owner.end();
    }
  });
});

describe('contacts', () => {
  it('shows a workspace only its own contacts', async () => {
    await inWorkspace(workspaceA, (c) => insertContact(c, workspaceA, '1001'));
    await inWorkspace(workspaceB, (c) => insertContact(c, workspaceB, '1001'));
    const seen = await inWorkspace(workspaceA, (c) => c.query('select workspace_id from contacts'));
    expect(seen.rows).toEqual([{ workspace_id: workspaceA }]);
  });

  it('keeps a number unique in a workspace, and allows several contacts without one', async () => {
    await expect(
      inWorkspace(workspaceA, (c) => insertContact(c, workspaceA, '1001')),
    ).rejects.toThrow(/contacts_workspace_number_unique/);
    await inWorkspace(workspaceA, (c) => insertContact(c, workspaceA, null));
    await inWorkspace(workspaceA, (c) => insertContact(c, workspaceA, null));
  });

  it('allows one billing address and one billing e-mail per contact', async () => {
    const contactId = await inWorkspace(workspaceA, async (c) => {
      const { rows } = await insertContact(c, workspaceA, '1002');
      return rows[0]?.id ?? '';
    });
    const address = (billing: boolean) =>
      inWorkspace(workspaceA, (c) =>
        c.query(
          `insert into contact_addresses (id, workspace_id, contact_id, street, zip, city, is_billing)
           values ($1, $2, $3, 'Marktgasse 3', '24103', 'Kiel', $4)`,
          [uuidv7(), workspaceA, contactId, billing],
        ),
      );
    await address(true);
    await address(false);
    await expect(address(true)).rejects.toThrow(/contact_addresses_one_billing/);
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query(
          `insert into contact_channels (id, workspace_id, contact_id, kind, value, is_billing_email)
           values ($1, $2, $3, 'phone', '0431 000000', true)`,
          [uuidv7(), workspaceA, contactId],
        ),
      ),
    ).rejects.toThrow(/contact_channels_billing_email_check/);
  });

  it('requires the name that fits the kind and refuses unknown roles', async () => {
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query(
          `insert into contacts (id, workspace_id, kind, display_name) values ($1, $2, 'person', 'x')`,
          [uuidv7(), workspaceA],
        ),
      ),
    ).rejects.toThrow(/contacts_name_check/);
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query(
          `insert into contacts (id, workspace_id, kind, last_name, display_name, roles)
           values ($1, $2, 'person', 'Lenz', 'Lenz', '{boss}')`,
          [uuidv7(), workspaceA],
        ),
      ),
    ).rejects.toThrow(/contacts_roles_check/);
  });
});

describe('products', () => {
  const insertProduct = (workspaceId: string, number: string | null, priceCents: number) =>
    inWorkspace(workspaceId, (c) =>
      c.query(
        `insert into products (id, workspace_id, number, kind, name, price_cents)
         values ($1, $2, $3, 'service', 'Website-Pflege', $4)`,
        [uuidv7(), workspaceId, number, priceCents],
      ),
    );

  it('shows a workspace only its own products and keeps a number unique in it', async () => {
    await insertProduct(workspaceA, 'P-0001', 8500);
    await insertProduct(workspaceB, 'P-0001', 8500);
    const seen = await inWorkspace(workspaceA, (c) => c.query('select workspace_id from products'));
    expect(seen.rows).toEqual([{ workspace_id: workspaceA }]);
    await expect(insertProduct(workspaceA, 'P-0001', 100)).rejects.toThrow(
      /products_workspace_number_unique/,
    );
  });

  it('R-GELD-01: refuses a negative price', async () => {
    await expect(insertProduct(workspaceA, null, -1)).rejects.toThrow(/products_price_check/);
  });
});

describe('categories', () => {
  const insertCategory = (
    workspaceId: string,
    values: { key: string | null; direction: string; position: string | null; system?: boolean },
  ) =>
    inWorkspace(workspaceId, (c) =>
      c.query(
        `insert into categories
           (id, workspace_id, key, name, group_key, direction, euer_position, is_system)
         values ($1, $2, $3, 'Software, Abos & Lizenzen', 'it', $4, $5, $6)`,
        [
          uuidv7(),
          workspaceId,
          values.key,
          values.direction,
          values.position,
          values.system ?? false,
        ],
      ),
    );

  it('keeps a start category once per workspace and separates workspaces', async () => {
    const software = { key: 'software', direction: 'expense', position: 'euer.ba.edv_laufend' };
    await insertCategory(workspaceA, { ...software, system: true });
    await insertCategory(workspaceB, { ...software, system: true });
    await expect(insertCategory(workspaceA, software)).rejects.toThrow(
      /categories_workspace_key_unique/,
    );
    const seen = await inWorkspace(workspaceA, (c) => c.query('select 1 from categories'));
    expect(seen.rowCount).toBe(1);
  });

  it('R-EUR-02: every category except a neutral one points to a position', async () => {
    await expect(
      insertCategory(workspaceA, { key: null, direction: 'expense', position: null }),
    ).rejects.toThrow(/categories_position_check/);
    await expect(
      insertCategory(workspaceA, { key: null, direction: 'neutral', position: 'euer.ba.uebrige' }),
    ).rejects.toThrow(/categories_position_check/);
    await insertCategory(workspaceA, { key: null, direction: 'neutral', position: null });
    await expect(
      insertCategory(workspaceA, {
        key: null,
        direction: 'expense',
        position: 'euer.ba.uebrige',
        system: true,
      }),
    ).rejects.toThrow(/categories_system_key_check/);
  });
});

describe('settings', () => {
  it('R-GOBD-10: the tax status series and the change log are append-only', async () => {
    await inWorkspace(workspaceA, (c) =>
      c.query(
        `insert into tax_status_periods (id, workspace_id, valid_from, regime, income_type, reason)
         values ($1, $2, '2026-01-01', 'small_business', 'freelance', 'Gründung')`,
        [uuidv7(), workspaceA],
      ),
    );
    await inWorkspace(workspaceA, (c) =>
      c.query(
        `insert into settings_changes (id, workspace_id, area, field, old_value, new_value)
         values ($1, $2, 'company', 'taxNumber', null, '12/345/67890')`,
        [uuidv7(), workspaceA],
      ),
    );
    for (const table of ['tax_status_periods', 'settings_changes']) {
      await expect(inWorkspace(workspaceA, (c) => c.query(`delete from ${table}`))).rejects.toThrow(
        /permission denied/,
      );
    }
    await expect(
      inWorkspace(workspaceA, (c) => c.query("update tax_status_periods set reason = 'x'")),
    ).rejects.toThrow(/permission denied/);

    const owner = new pg.Client({ connectionString: database.migratorUrl });
    await owner.connect();
    try {
      await expect(owner.query("update settings_changes set field = 'x'")).rejects.toThrow(
        /append-only/,
      );
      await expect(owner.query('truncate tax_status_periods')).rejects.toThrow(/append-only/);
    } finally {
      await owner.end();
    }
  });

  it('prints at most one bank account on documents and keeps one default template per kind', async () => {
    const bank = () =>
      inWorkspace(workspaceA, (c) =>
        c.query(
          `insert into company_bank_details (id, workspace_id, bank_name, iban, holder, show_on_documents)
           values ($1, $2, 'Musterbank', 'DE89370400440532013000', 'Jana Petersen', true)`,
          [uuidv7(), workspaceA],
        ),
      );
    await bank();
    await expect(bank()).rejects.toThrow(/company_bank_details_one_on_documents/);

    const template = () =>
      inWorkspace(workspaceA, (c) =>
        c.query(
          `insert into text_templates (id, workspace_id, kind, name, body, is_default)
           values ($1, $2, 'invoice_footer', 'Standard', 'Vielen Dank.', true)`,
          [uuidv7(), workspaceA],
        ),
      );
    await template();
    await expect(template()).rejects.toThrow(/text_templates_one_default_per_kind/);
  });
});
