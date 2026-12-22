// Acceptance of contacts – contacts: numbers (R-NUM-01/02), uniqueness, archiving (CON-10),
// IBAN search, keyset pagination on an index, events and audit entries, access and isolation.
import {
  billingRecipientSchema,
  contactListResponseSchema,
  contactSchema,
  type Contact,
  type CreateContactRequest,
} from '@billjack/contracts';
import { createDatabase, schema, uuidv7 } from '@billjack/db';
import { asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { composeApp } from '../../kernel/app-factory.ts';
import { numbering } from '../../kernel/index.ts';
import {
  startTestbed,
  PUBLIC_ORIGIN,
  PUBLIC_URL,
  type Testbed,
} from '../../kernel/testing/testbed.ts';
import { TEST_SESSION_HEADER } from '../../kernel/testing/test-sessions.ts';
import { contactsModule } from './module.ts';
import { findContactsByIban, getBillingRecipient, getContact, searchContacts } from './public.ts';
import * as repo from './repo.ts';
import { createContact } from './service.ts';

const IBAN = 'DE89 3704 0044 0532 0130 00';

let bed: Testbed;
let app: ReturnType<typeof composeApp<readonly [typeof contactsModule]>>;

beforeAll(async () => {
  bed = await startTestbed();
  app = composeApp(
    {
      runtime: bed.runtime,
      identity: bed.identity,
      sessions: bed.sessions,
      publicUrl: PUBLIC_URL,
      production: false,
      clientIp: () => '192.0.2.10',
    },
    [contactsModule],
  );
  await bed.inWorkspace(bed.workspaces.a, (ctx) =>
    numbering.change(ctx, 'contact', { format: 'K-%NUMBER', nextValue: 1001 }),
  );
}, 180_000);

afterAll(async () => {
  await bed?.close();
});

interface Call {
  readonly method?: string;
  readonly session?: string | null;
  readonly body?: unknown;
}

const owner = () => bed.signIn(bed.users.owner);
const readonlyUser = () => bed.signIn(bed.users.readonly);
const otherWorkspace = () =>
  bed.signIn(bed.users.ownerB, { activeWorkspaceId: bed.workspaces.b.id });

async function call(path: string, { method = 'GET', session = owner(), body }: Call = {}) {
  const headers: Record<string, string> = {};
  if (session) headers[TEST_SESSION_HEADER] = session;
  if (method !== 'GET') headers['Origin'] = PUBLIC_ORIGIN;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return app.request(`/api/v1/contacts${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const person = (overrides: Partial<CreateContactRequest> = {}): CreateContactRequest => ({
  kind: 'person',
  roles: ['customer'],
  salutation: 'mr',
  title: null,
  firstName: 'Tobias',
  lastName: 'Lenz',
  nameAddition: null,
  organizationName: null,
  parentOrganizationId: null,
  position: null,
  formOfAddress: 'formal',
  paymentTermDays: null,
  isBusiness: false,
  vatId: null,
  notes: null,
  customFields: {},
  addresses: [],
  channels: [],
  bankAccounts: [],
  ...overrides,
});

const organization = (overrides: Partial<CreateContactRequest> = {}): CreateContactRequest =>
  person({
    kind: 'organization',
    salutation: null,
    firstName: null,
    lastName: null,
    organizationName: 'Bäckerei Sonnenkorn',
    ...overrides,
  });

const address = (city: string, isBilling = false) => ({
  label: null,
  street: 'Mühlenweg 4',
  addressAddition: null,
  zip: '24103',
  city,
  country: 'DE',
  isBilling,
});

const email = (value: string, isBillingEmail = false) => ({
  kind: 'email' as const,
  value,
  label: null,
  isBillingEmail,
});

async function create(input: CreateContactRequest, session = owner()): Promise<Contact> {
  const response = await call('', { method: 'POST', session, body: input });
  expect(response.status).toBe(201);
  return contactSchema.parse(await response.json());
}

const errorOf = async (response: Response) =>
  ((await response.json()) as { error: { code: string } }).error;

const events = async (type: string) => {
  await bed.settle();
  return bed.inWorkspace(bed.workspaces.a, (ctx) =>
    ctx.db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, type))
      .orderBy(asc(schema.auditLog.seq)),
  );
};

describe('access and isolation', () => {
  it('answers 401 without a session on every route', async () => {
    const id = uuidv7();
    const attempts = [
      call('', { session: null }),
      call('', { method: 'POST', session: null, body: person() }),
      call(`/${id}`, { session: null }),
      call(`/${id}`, { method: 'PATCH', session: null, body: person() }),
      call(`/${id}/archive`, { method: 'POST', session: null }),
      call(`/${id}/unarchive`, { method: 'POST', session: null }),
    ];
    for (const response of await Promise.all(attempts)) expect(response.status).toBe(401);
  });

  it('lets readonly read and refuses every change with 403', async () => {
    const contact = await create(person({ lastName: 'Leseprobe' }));
    const session = readonlyUser();
    expect((await call('', { session })).status).toBe(200);
    expect((await call(`/${contact.id}`, { session })).status).toBe(200);
    const attempts = [
      call('', { method: 'POST', session, body: person() }),
      call(`/${contact.id}`, { method: 'PATCH', session, body: person() }),
      call(`/${contact.id}/archive`, { method: 'POST', session }),
      call(`/${contact.id}/unarchive`, { method: 'POST', session }),
    ];
    for (const response of await Promise.all(attempts)) expect(response.status).toBe(403);
  });

  it('answers 404 for a contact of another workspace – on every route', async () => {
    const contact = await create(person({ lastName: 'Fremdzugriff' }));
    const session = otherWorkspace();
    const attempts = [
      call(`/${contact.id}`, { session }),
      call(`/${contact.id}`, { method: 'PATCH', session, body: person() }),
      call(`/${contact.id}/archive`, { method: 'POST', session }),
      call(`/${contact.id}/unarchive`, { method: 'POST', session }),
    ];
    for (const response of await Promise.all(attempts)) {
      expect(response.status).toBe(404);
    }
    const list = contactListResponseSchema.parse(await (await call('', { session })).json());
    expect(list.items).toEqual([]);
    expect(list.counts.all).toBe(0);
  });

  it('answers 404 for an unknown ID and 400 for a malformed one', async () => {
    expect((await call(`/${uuidv7()}`)).status).toBe(404);
    expect((await call('/kein-id')).status).toBe(400);
  });
});

describe('create and read', () => {
  it('creates a person with the next number, builds names and search text, emits event and audit entry', async () => {
    const created = await create(
      person({
        title: 'Dr.',
        firstName: 'Mira',
        lastName: 'Petersen',
        salutation: 'ms',
        addresses: [address('Kiel', true), address('Hamburg')],
        channels: [
          email('Mira.Petersen@billjack.example', true),
          { kind: 'phone', value: '+49 431 555 0101', label: null, isBillingEmail: false },
        ],
        bankAccounts: [{ iban: IBAN, holder: 'Mira Petersen' }],
        customFields: { Steuernummer: '12/345/67890' },
      }),
    );
    expect(created.displayName).toBe('Dr. Mira Petersen');
    expect(created.number).toMatch(/^K-\d+$/);
    expect(created.addresses.map((a) => a.city)).toEqual(['Kiel', 'Hamburg']);
    expect(created.bankAccounts[0]?.iban).toBe('DE89370400440532013000');
    expect(created.archivedAt).toBeNull();

    const fetched = contactSchema.parse(await (await call(`/${created.id}`)).json());
    expect(fetched).toEqual(created);

    const row = await bed.inWorkspace(bed.workspaces.a, (ctx) => repo.findRow(ctx, created.id));
    expect(row?.searchText).toBe(
      `dr. mira petersen ${created.number?.toLowerCase()} mira petersen kiel hamburg mira.petersen@billjack.example`,
    );
    const entries = (await events('contact.created')).filter((e) => e.entityId === created.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.summary).toContain('Dr. Mira Petersen');
  });

  it('creates an organization and loads the organization of a person', async () => {
    const org = await create(organization());
    expect(org.displayName).toBe('Bäckerei Sonnenkorn');
    const member = await create(person({ parentOrganizationId: org.id }));
    expect(member.parentOrganization).toEqual({ id: org.id, displayName: 'Bäckerei Sonnenkorn' });
  });

  it('refuses incomplete or inconsistent input with 400 and field paths', async () => {
    const cases: [CreateContactRequest, string][] = [
      [person({ lastName: null }), 'lastName'],
      [organization({ organizationName: null }), 'organizationName'],
      [person({ addresses: [address('Kiel', true), address('Bonn', true)] }), 'addresses'],
      [
        person({
          channels: [email('a@billjack.example', true), email('b@billjack.example', true)],
        }),
        'channels',
      ],
      [
        person({ bankAccounts: [{ iban: 'DE89370400440532013001', holder: null }] }),
        'bankAccounts.0.iban',
      ],
    ];
    for (const [body, path] of cases) {
      const response = await call('', { method: 'POST', body });
      expect(response.status).toBe(400);
      const error = (await response.json()) as {
        error: { code: string; details: { issues: { path: string }[] } };
      };
      expect(error.error.code).toBe('VALIDATION_FAILED');
      expect(error.error.details.issues.map((issue) => issue.path)).toContain(path);
    }
  });

  it('stores nothing when the request fails', async () => {
    const before = contactListResponseSchema.parse(await (await call('?limit=200')).json());
    await call('', { method: 'POST', body: person({ lastName: null }) });
    const after = contactListResponseSchema.parse(await (await call('?limit=200')).json());
    expect(after.counts.all).toBe(before.counts.all);
  });
});

describe('numbers', () => {
  it('R-NUM-01/02: parallel creations get distinct, consecutive numbers', async () => {
    const created = await Promise.all(
      Array.from({ length: 8 }, (_, index) => create(person({ lastName: `Parallel${index}` }))),
    );
    const values = created.map((c) => Number(c.number?.slice(2))).sort((a, b) => a - b);
    expect(new Set(values).size).toBe(8);
    expect(values.at(-1)! - values[0]!).toBe(7);
  });

  it('R-NUM-01/02: a failed creation consumes no number', async () => {
    const before = await bed.inWorkspace(bed.workspaces.a, (ctx) => numbering.get(ctx, 'contact'));
    await expect(
      bed.inWorkspace(bed.workspaces.a, async (ctx) => {
        await createContact(ctx, person({ lastName: 'Abbruch' }));
        throw new Error('rolled back after the number was taken');
      }),
    ).rejects.toThrow('rolled back');
    const after = await bed.inWorkspace(bed.workspaces.a, (ctx) => numbering.get(ctx, 'contact'));
    expect(after.nextValue).toBe(before.nextValue);
    const next = await create(person({ lastName: 'Danach' }));
    expect(next.number).toBe(`K-${before.nextValue}`);
  });

  it('R-NUM-01: an automatic number steps over one that is in use (given by hand or by an import)', async () => {
    const probe = await create(person({ lastName: 'Probe' }));
    const next = Number((probe.number ?? '').replace('K-', '')) + 1;
    await create(person({ lastName: 'Vergeben', number: `K-${next}` }));
    await create(person({ lastName: 'AuchVergeben', number: `K-${next + 1}` }));
    const automatic = await create(person({ lastName: 'Automatisch' }));
    expect(automatic.number).toBe(`K-${next + 2}`);
  });

  it('CONTACT_NUMBER_TAKEN: refuses a manual number that exists, on create and on update', async () => {
    const first = await create(person({ lastName: 'Erste', number: 'LF-77' }));
    expect(first.number).toBe('LF-77');
    const duplicate = await call('', {
      method: 'POST',
      body: person({ lastName: 'Zweite', number: 'LF-77' }),
    });
    expect(duplicate.status).toBe(409);
    expect((await errorOf(duplicate)).code).toBe('CONTACT_NUMBER_TAKEN');

    const other = await create(person({ lastName: 'Dritte' }));
    const update = await call(`/${other.id}`, {
      method: 'PATCH',
      body: person({ lastName: 'Dritte', number: 'LF-77' }),
    });
    expect(update.status).toBe(409);
    expect((await errorOf(update)).code).toBe('CONTACT_NUMBER_TAKEN');
    // The number of the contact itself is no clash.
    const same = await call(`/${first.id}`, {
      method: 'PATCH',
      body: person({ lastName: 'Erste', number: 'LF-77' }),
    });
    expect(same.status).toBe(200);
  });

  it('allows several contacts without a number, and keeps the number when left out on update', async () => {
    const a = await create(person({ lastName: 'OhneA', number: null }));
    const b = await create(person({ lastName: 'OhneB', number: null }));
    expect([a.number, b.number]).toEqual([null, null]);
    const numbered = await create(person({ lastName: 'Behalten' }));
    const updated = contactSchema.parse(
      await (
        await call(`/${numbered.id}`, { method: 'PATCH', body: person({ lastName: 'Behalten2' }) })
      ).json(),
    );
    expect(updated.number).toBe(numbered.number);
  });
});

describe('update', () => {
  it('replaces the whole record, keeps display name and search text current, emits contact.updated', async () => {
    const created = await create(
      person({
        lastName: 'Alt',
        addresses: [address('Kiel', true)],
        channels: [email('alt@billjack.example', true)],
        bankAccounts: [{ iban: IBAN, holder: null }],
      }),
    );
    const response = await call(`/${created.id}`, {
      method: 'PATCH',
      body: person({
        lastName: 'Neu',
        firstName: 'Nele',
        addresses: [address('Lübeck')],
        channels: [email('neu@billjack.example')],
        bankAccounts: [],
        notes: 'Bitte nur per Post',
      }),
    });
    expect(response.status).toBe(200);
    const updated = contactSchema.parse(await response.json());
    expect(updated.displayName).toBe('Nele Neu');
    expect(updated.addresses.map((a) => a.city)).toEqual(['Lübeck']);
    expect(updated.bankAccounts).toEqual([]);
    const row = await bed.inWorkspace(bed.workspaces.a, (ctx) => repo.findRow(ctx, created.id));
    expect(row?.searchText).toContain('nele neu');
    expect(row?.searchText).toContain('lübeck');
    expect(row?.searchText).not.toContain('alt@billjack.example');

    const entries = (await events('contact.updated')).filter((e) => e.entityId === created.id);
    expect(entries).toHaveLength(1);
    // Free texts never reach the audit log.
    expect(JSON.stringify(entries[0]?.diff)).not.toContain('Post');
    expect(JSON.stringify(entries[0]?.diff)).not.toContain('neu@billjack');
  });

  it('writes no event when nothing changed', async () => {
    const created = await create(person({ lastName: 'Unverändert' }));
    const before = (await events('contact.updated')).length;
    expect(
      (await call(`/${created.id}`, { method: 'PATCH', body: person({ lastName: 'Unverändert' }) }))
        .status,
    ).toBe(200);
    expect((await events('contact.updated')).length).toBe(before);
  });

  it('CONTACT_PARENT_INVALID: only an organization of the workspace, not the contact itself', async () => {
    const aPerson = await create(person({ lastName: 'KeineOrganisation' }));
    const org = await create(organization({ organizationName: 'Elternfirma' }));
    const foreignOrg = await bed.inWorkspace(bed.workspaces.b, (ctx) =>
      createContact(ctx, organization({ organizationName: 'Fremdfirma' })),
    );
    const subject = await create(person({ lastName: 'Kind' }));
    for (const parentOrganizationId of [aPerson.id, subject.id, foreignOrg.id, uuidv7()]) {
      const response = await call(`/${subject.id}`, {
        method: 'PATCH',
        body: person({ lastName: 'Kind', parentOrganizationId }),
      });
      expect(response.status).toBe(422);
      expect((await errorOf(response)).code).toBe('CONTACT_PARENT_INVALID');
    }
    const create422 = await call('', {
      method: 'POST',
      body: person({ lastName: 'Neu', parentOrganizationId: aPerson.id }),
    });
    expect(create422.status).toBe(422);
    const ok = await call(`/${subject.id}`, {
      method: 'PATCH',
      body: person({ lastName: 'Kind', parentOrganizationId: org.id }),
    });
    expect(ok.status).toBe(200);
    // An organization with persons cannot become a person.
    const turn = await call(`/${org.id}`, {
      method: 'PATCH',
      body: person({ lastName: 'Nun Person' }),
    });
    expect(turn.status).toBe(422);
  });
});

describe('archiving (CON-10)', () => {
  it('hides archived contacts from list and search, keeps them readable and can restore them', async () => {
    const created = await create(person({ lastName: 'Archivprobe' }));
    const archive = await call(`/${created.id}/archive`, { method: 'POST' });
    expect(archive.status).toBe(200);
    expect(contactSchema.parse(await archive.json()).archivedAt).not.toBeNull();

    const names = async (query: string) =>
      contactListResponseSchema
        .parse(await (await call(`?q=archivprobe${query}`)).json())
        .items.map((i) => i.id);
    expect(await names('')).toEqual([]);
    expect(await names('&archived=include')).toEqual([created.id]);
    expect(await names('&archived=only')).toEqual([created.id]);
    expect(
      await bed.inWorkspace(bed.workspaces.a, (ctx) =>
        searchContacts(ctx, { q: 'archivprobe', limit: 10 }),
      ),
    ).toEqual([]);
    expect((await call(`/${created.id}`)).status).toBe(200);
    expect(
      await bed.inWorkspace(bed.workspaces.a, (ctx) => getContact(ctx, created.id)),
    ).not.toBeNull();

    const restore = await call(`/${created.id}/unarchive`, { method: 'POST' });
    expect(contactSchema.parse(await restore.json()).archivedAt).toBeNull();
    expect(await names('')).toEqual([created.id]);

    expect((await events('contact.archived')).some((e) => e.entityId === created.id)).toBe(true);
    expect((await events('contact.unarchived')).some((e) => e.entityId === created.id)).toBe(true);
  });

  it('has no delete route', async () => {
    const created = await create(person({ lastName: 'Bleibt' }));
    expect((await call(`/${created.id}`, { method: 'DELETE' })).status).toBe(404);
  });
});

describe('IBAN', () => {
  it('finds contacts by IBAN with and without spaces, in lower case too, and only in the workspace', async () => {
    const created = await create(
      person({ lastName: 'Zahler', bankAccounts: [{ iban: IBAN, holder: null }] }),
    );
    for (const variant of [IBAN, 'DE89370400440532013000', 'de89 3704 0044 0532 0130 00']) {
      const found = await bed.inWorkspace(bed.workspaces.a, (ctx) =>
        findContactsByIban(ctx, variant),
      );
      expect(found.map((f) => f.id)).toContain(created.id);
    }
    expect(await bed.inWorkspace(bed.workspaces.b, (ctx) => findContactsByIban(ctx, IBAN))).toEqual(
      [],
    );
  });
});

describe('list (CON-01)', () => {
  it('searches every word, filters by role and kind and counts per role tab', async () => {
    const supplier = await create(
      organization({
        organizationName: 'Druckerei Möwenpost',
        roles: ['supplier'],
        addresses: [address('Flensburg', true)],
        channels: [email('kontakt@moewenpost.billjack.example', true)],
      }),
    );
    await create(
      organization({
        organizationName: 'Möwenpost Partner',
        roles: ['partner', 'customer'],
        addresses: [address('Husum', true)],
      }),
    );
    const list = async (query: string) =>
      contactListResponseSchema.parse(await (await call(`?${query}`)).json());

    const both = await list('q=m%C3%B6wenpost');
    expect(both.items.map((i) => i.displayName)).toEqual([
      'Druckerei Möwenpost',
      'Möwenpost Partner',
    ]);
    expect(both.counts).toMatchObject({ all: 2, supplier: 1, partner: 1, customer: 1, lead: 0 });

    // Words may come in any order; every one must occur.
    expect((await list('q=flensburg+druckerei')).items.map((i) => i.id)).toEqual([supplier.id]);
    expect((await list('q=flensburg+husum')).items).toEqual([]);
    // The tabs keep their numbers while one is selected.
    const tab = await list('q=m%C3%B6wenpost&role=supplier');
    expect(tab.items.map((i) => i.id)).toEqual([supplier.id]);
    expect(tab.counts.all).toBe(2);
    expect(tab.items[0]).toMatchObject({
      city: 'Flensburg',
      billingEmail: 'kontakt@moewenpost.billjack.example',
      archived: false,
    });
    // Special characters are searched literally.
    expect((await list('q=%25')).items).toEqual([]);
    expect((await list('q=_')).items).toEqual([]);
    expect((await list('kind=person&q=m%C3%B6wenpost')).items).toEqual([]);
  });

  it('sorts by name and number, in both directions', async () => {
    const list = async (sort: string) =>
      contactListResponseSchema.parse(await (await call(`?limit=200&sort=${sort}`)).json()).items;
    const asc = (await list('name')).map((i) => i.displayName);
    expect((await list('-name')).map((i) => i.displayName)).toEqual([...asc].reverse());
    const byNumber = (await list('number')).map((i) => i.number ?? '');
    expect(byNumber).toEqual([...byNumber].sort());
    expect((await list('-number')).map((i) => i.number ?? '')).toEqual([...byNumber].reverse());
  });

  it('refuses a cursor of another sorting or a broken one', async () => {
    expect((await call('?cursor=kaputt')).status).toBe(400);
    const page = contactListResponseSchema.parse(await (await call('?limit=1')).json());
    expect(page.nextCursor).toBeDefined();
    expect((await call(`?limit=1&sort=-name&cursor=${page.nextCursor}`)).status).toBe(400);
  });
});

describe('list at scale (index and stable pages)', () => {
  const TOTAL = 5000;
  let workspace: Testbed['workspaces']['b'];
  let session: string;
  let existing = 0;

  beforeAll(async () => {
    workspace = bed.workspaces.b;
    session = bed.signIn(bed.users.ownerB, { activeWorkspaceId: workspace.id });
    existing = contactListResponseSchema.parse(await (await call('', { session })).json()).counts
      .all;
    // 5,000 contacts with only 60 different names: pages must not repeat or skip equal names.
    for (let from = 0; from < TOTAL; from += 1000) {
      await bed.inWorkspace(workspace, (ctx) =>
        ctx.db.insert(schema.contacts).values(
          Array.from({ length: 1000 }, (_, offset) => {
            const name = `Kunde ${String((from + offset) % 60).padStart(2, '0')}`;
            return {
              workspaceId: workspace.id,
              number: `N-${from + offset}`,
              kind: 'organization' as const,
              organizationName: name,
              displayName: name,
              searchText: `${name.toLowerCase()} n-${from + offset}`,
            };
          }),
        ),
      );
    }
    // Only the owner of the table may gather statistics.
    const owner = createDatabase(bed.database.migratorUrl);
    try {
      await owner.db.execute(sql`analyze contacts`);
    } finally {
      await owner.close();
    }
  }, 120_000);

  const walk = async (query: string) => {
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const response = await call(`?limit=200&${query}${cursor ? `&cursor=${cursor}` : ''}`, {
        session,
      });
      expect(response.status).toBe(200);
      const page = contactListResponseSchema.parse(await response.json());
      seen.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor;
    } while (cursor);
    return seen;
  };

  it('delivers every contact exactly once in every sorting', async () => {
    for (const sort of ['name', '-name', 'number', '-number']) {
      const seen = await walk(`sort=${sort}`);
      expect(seen).toHaveLength(TOTAL + existing);
      expect(new Set(seen).size).toBe(seen.length);
    }
  }, 120_000);

  it('uses the index of the sort order for pagination, without sorting', async () => {
    const plan = await bed.inWorkspace(workspace, async (ctx) => {
      const query = repo.listQuery(
        ctx,
        { words: [], archived: 'exclude' },
        'name',
        { value: 'Kunde 30', id: uuidv7() },
        51,
      );
      const rows = await ctx.db.execute<{ 'QUERY PLAN': string }>(sql`explain ${query}`);
      return rows.rows.map((row) => row['QUERY PLAN']).join('\n');
    });
    expect(plan).toContain('contacts_workspace_name_idx');
    expect(plan).not.toMatch(/\bSort\b/);
  });
});

describe('billing recipient', () => {
  const recipient = (id: string) =>
    bed.inWorkspace(bed.workspaces.a, async (ctx) =>
      billingRecipientSchema.parse(await getBillingRecipient(ctx, id)),
    );

  it('an organization is the recipient itself, without a contact person', async () => {
    const org = await create(
      organization({
        paymentTermDays: 30,
        isBusiness: true,
        vatId: 'DE123456789',
        addresses: [address('Kiel', true)],
        channels: [email('buero@sonnenkorn.billjack.example', true)],
      }),
    );
    const result = await recipient(org.id);
    expect(result).toMatchObject({
      name: 'Bäckerei Sonnenkorn',
      contactPerson: null,
      addressLines: ['Mühlenweg 4', '24103 Kiel'],
      country: 'DE',
      email: 'buero@sonnenkorn.billjack.example',
      greeting: 'Guten Tag',
      paymentTermDays: 30,
      isBusiness: true,
    });
  });

  it('a person of an organization: the organization is the recipient, address and e-mail fall back to it', async () => {
    const org = await create(
      organization({
        organizationName: 'Nordlicht Kunde',
        paymentTermDays: 14,
        addresses: [address('Kiel', true)],
        channels: [email('rechnung@nordlicht-kunde.billjack.example', true)],
      }),
    );
    const bare = await create(person({ parentOrganizationId: org.id }));
    const first = await recipient(bare.id);
    expect(first).toMatchObject({
      name: 'Nordlicht Kunde',
      contactPerson: 'Tobias Lenz',
      addressLines: ['Mühlenweg 4', '24103 Kiel'],
      email: 'rechnung@nordlicht-kunde.billjack.example',
      paymentTermDays: 14,
      greeting: 'Guten Tag Herr Lenz',
    });

    const own = await create(
      person({
        parentOrganizationId: org.id,
        paymentTermDays: 7,
        formOfAddress: 'informal',
        firstName: 'Mira',
        lastName: 'Petersen',
        salutation: 'ms',
        addresses: [{ ...address('Lübeck', true), street: 'Hafenstraße 2' }],
        channels: [email('mira@nordlicht-kunde.billjack.example', true)],
      }),
    );
    expect(await recipient(own.id)).toMatchObject({
      name: 'Nordlicht Kunde',
      contactPerson: 'Mira Petersen',
      addressLines: ['Hafenstraße 2', '24103 Lübeck'],
      email: 'mira@nordlicht-kunde.billjack.example',
      paymentTermDays: 7,
      greeting: 'Hallo Mira',
    });
  });

  it('a person without organization is the recipient; without address and term the lists stay empty', async () => {
    const alone = await create(person({ lastName: 'Allein' }));
    expect(await recipient(alone.id)).toMatchObject({
      name: 'Tobias Allein',
      contactPerson: null,
      addressLines: [],
      country: null,
      email: null,
      paymentTermDays: null,
    });
  });

  it('answers 404 for a contact of another workspace', async () => {
    const alone = await create(person({ lastName: 'Nebenan' }));
    await expect(
      bed.inWorkspace(bed.workspaces.b, (ctx) => getBillingRecipient(ctx, alone.id)),
    ).rejects.toMatchObject({ status: 404 });
  });
});
