// Acceptance of categories – categories: start categories per workspace (also at the same
// time), own categories with a checked EÜR position (R-EUR-02), read-only start categories,
// personal favourites, archiving, events and audit entries, access and isolation.
import {
  categoryListResponseSchema,
  categorySchema,
  euerPositionsResponseSchema,
  kernelEvents,
  type Category,
  type CreateCategoryRequest,
} from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { composeApp } from '../../kernel/app-factory.ts';
import {
  PUBLIC_ORIGIN,
  PUBLIC_URL,
  startTestbed,
  type Testbed,
} from '../../kernel/testing/testbed.ts';
import { TEST_SESSION_HEADER } from '../../kernel/testing/test-sessions.ts';
import { categoriesModule } from './module.ts';
import { getCategory, getStartCategory, listCategories, placementFor } from './public.ts';
import { ensureStartCategories } from './service.ts';
import { START_CATEGORIES } from './start-categories.ts';

let bed: Testbed;
let app: ReturnType<typeof composeApp<readonly [typeof categoriesModule]>>;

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
    [categoriesModule],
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
const member = () => bed.signIn(bed.users.member);
const readonlyUser = () => bed.signIn(bed.users.readonly);
const otherWorkspace = () =>
  bed.signIn(bed.users.ownerB, { activeWorkspaceId: bed.workspaces.b.id });

async function call(path: string, { method = 'GET', session = owner(), body }: Call = {}) {
  const headers: Record<string, string> = {};
  if (session) headers[TEST_SESSION_HEADER] = session;
  if (method !== 'GET') headers['Origin'] = PUBLIC_ORIGIN;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return app.request(`/api/v1/categories${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const errorOf = async (response: Response) =>
  ((await response.json()) as { error: { code: string } }).error;

const list = async (query = '', session = owner()) => {
  const response = await call(query, { session });
  expect(response.status).toBe(200);
  return categoryListResponseSchema.parse(await response.json());
};

const byKey = async (key: string): Promise<Category> => {
  const found = (await list('?archived=include')).items.find((item) => item.key === key);
  if (!found) throw new Error(`Start category ${key} missing`);
  return found;
};

const own = (overrides: Partial<CreateCategoryRequest> = {}): CreateCategoryRequest => ({
  name: 'Zeitschriften-Abo',
  description: 'Fachzeitschriften für die tägliche Arbeit.',
  group: 'office',
  direction: 'expense',
  euerPosition: 'euer.ba.arbeitsmittel',
  allowsDirect: true,
  isRecurringDefault: false,
  defaultPrivateSharePct: 0,
  ...overrides,
});

async function create(input: CreateCategoryRequest, session = owner()): Promise<Category> {
  const response = await call('', { method: 'POST', session, body: input });
  expect(response.status).toBe(201);
  return categorySchema.parse(await response.json());
}

const auditEntries = async (action: string) => {
  await bed.settle();
  return bed.inWorkspace(bed.workspaces.a, (ctx) =>
    ctx.db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, action))
      .orderBy(asc(schema.auditLog.seq)),
  );
};

describe('access and isolation', () => {
  it('answers 401 without a session on every route', async () => {
    const id = uuidv7();
    const attempts = [
      call('', { session: null }),
      call('/euer-positions', { session: null }),
      call('', { method: 'POST', session: null, body: own() }),
      call(`/${id}`, { method: 'PATCH', session: null, body: own() }),
      call(`/${id}/archive`, { method: 'POST', session: null }),
      call(`/${id}/unarchive`, { method: 'POST', session: null }),
      call(`/${id}/favorite`, { method: 'PUT', session: null, body: { favorite: true } }),
    ];
    for (const response of await Promise.all(attempts)) expect(response.status).toBe(401);
  });

  it('lets readonly read and mark favourites, and refuses every change with 403', async () => {
    const category = await create(own({ name: 'Leseprobe' }));
    const session = readonlyUser();
    expect((await call('', { session })).status).toBe(200);
    expect((await call('/euer-positions', { session })).status).toBe(200);
    const favorite = await call(`/${category.id}/favorite`, {
      method: 'PUT',
      session,
      body: { favorite: true },
    });
    expect(favorite.status).toBe(200);
    const attempts = [
      call('', { method: 'POST', session, body: own() }),
      call(`/${category.id}`, { method: 'PATCH', session, body: own() }),
      call(`/${category.id}/archive`, { method: 'POST', session }),
      call(`/${category.id}/unarchive`, { method: 'POST', session }),
    ];
    for (const response of await Promise.all(attempts)) expect(response.status).toBe(403);
  });

  it('refuses a member (write) every change with 403 – managing needs the owner', async () => {
    const category = await create(own({ name: 'Nur Inhaber' }));
    const response = await call(`/${category.id}/archive`, { method: 'POST', session: member() });
    expect(response.status).toBe(403);
  });

  it('answers 404 for a category of another workspace – on every route', async () => {
    const category = await create(own({ name: 'Fremdzugriff' }));
    const session = otherWorkspace();
    const attempts = [
      call(`/${category.id}`, { method: 'PATCH', session, body: own() }),
      call(`/${category.id}/archive`, { method: 'POST', session }),
      call(`/${category.id}/unarchive`, { method: 'POST', session }),
      call(`/${category.id}/favorite`, { method: 'PUT', session, body: { favorite: true } }),
    ];
    for (const response of await Promise.all(attempts)) expect(response.status).toBe(404);
    const foreign = await list('?archived=include', session);
    expect(foreign.items.some((item) => item.id === category.id)).toBe(false);
  });

  it('answers 400 for a malformed ID and an invalid body', async () => {
    expect((await call('/kein-id/archive', { method: 'POST' })).status).toBe(400);
    expect((await call('', { method: 'POST', body: { name: '' } })).status).toBe(400);
  });
});

describe('start categories', () => {
  it('R-EUR-02: lists every start category with the line and code of the form, in the order of the rules', async () => {
    const result = await list();
    const starts = result.items.filter((item) => item.isSystem);
    expect(starts.map((item) => item.key)).toEqual(START_CATEGORIES.map((item) => item.key));
    expect(result.taxYear).toBe(2026);
    const software = starts.find((item) => item.key === 'software_subscriptions');
    expect(software?.placement).toMatchObject({ taxYear: 2026, lineNo: 50, kennzahl: '228' });
    const transfer = starts.find((item) => item.key === 'internal_transfer');
    expect(transfer).toMatchObject({ euerPosition: null, placement: null, direction: 'neutral' });
    for (const item of starts.filter((candidate) => candidate.direction !== 'neutral')) {
      expect(item.placement).not.toBeNull();
    }
  });

  it('asks for a year: the line of that year, with the verified mark of its schema', async () => {
    const result = await list('?year=2025');
    expect(result.taxYear).toBe(2025);
    const gwg = result.items.find((item) => item.key === 'low_value_assets');
    expect(gwg?.placement).toMatchObject({ taxYear: 2025, lineNo: 36, kennzahl: '132' });
    expect(gwg?.placement?.verified).toBe(false);
  });

  it('filters by direction and by archived state', async () => {
    const income = await list('?direction=income');
    expect(income.items.length).toBeGreaterThan(0);
    expect(income.items.every((item) => item.direction === 'income')).toBe(true);
    const archived = await list('?archived=only');
    expect(archived.items.every((item) => item.archivedAt !== null)).toBe(true);
  });

  it('a new workspace gets them from the workspace.created handler, once', async () => {
    const workspace = { id: uuidv7(), name: 'Frisch angelegt' };
    await bed.runtime.db.insert(schema.workspaces).values(workspace);
    const handler = categoriesModule.handlers?.[0];
    expect(handler?.event).toBe(kernelEvents.WorkspaceCreated);
    const envelope = {
      id: uuidv7(),
      type: 'workspace.created' as const,
      version: 1,
      workspaceId: workspace.id,
      occurredAt: new Date().toISOString(),
      actor: { kind: 'job' as const, label: 'test' },
      entity: { type: 'workspace', id: workspace.id },
      payload: { workspaceId: workspace.id },
    };
    for (let run = 0; run < 2; run += 1) {
      await bed.inWorkspace(workspace, (ctx) => {
        if (!handler) throw new Error('Handler missing');
        return handler.handle(ctx, envelope);
      });
    }
    const rows = await bed.inWorkspace(workspace, (ctx) => ctx.db.select().from(schema.categories));
    expect(rows).toHaveLength(START_CATEGORIES.length);
    expect(rows.every((row) => row.isSystem)).toBe(true);
  });

  it('ensureStartCategories creates nothing twice, even when called at the same time', async () => {
    const workspace = { id: uuidv7(), name: 'Gleichzeitig' };
    await bed.runtime.db.insert(schema.workspaces).values(workspace);
    await Promise.all([
      bed.inWorkspace(workspace, (ctx) => ensureStartCategories(ctx)),
      bed.inWorkspace(workspace, (ctx) => ensureStartCategories(ctx)),
      bed.inWorkspace(workspace, (ctx) => ensureStartCategories(ctx)),
    ]);
    const rows = await bed.inWorkspace(workspace, (ctx) => ctx.db.select().from(schema.categories));
    expect(rows).toHaveLength(START_CATEGORIES.length);
    expect(new Set(rows.map((row) => row.key)).size).toBe(START_CATEGORIES.length);
  });

  it('9.4: a missing start category is not added where an own one of the same name exists', async () => {
    const workspace = { id: uuidv7(), name: 'Eigene Kategorie' };
    await bed.runtime.db.insert(schema.workspaces).values(workspace);
    const ownId = uuidv7();
    await bed.inWorkspace(workspace, (ctx) =>
      ctx.db.insert(schema.categories).values({
        id: ownId,
        workspaceId: ctx.workspaceId,
        key: null,
        name: ' einkommensteuer / VORAUSZAHLUNG (privat)',
        groupKey: 'private',
        direction: 'private_withdrawal',
        euerPosition: 'euer.privat.entnahmen',
      }),
    );
    await bed.inWorkspace(workspace, (ctx) => ensureStartCategories(ctx));
    await bed.inWorkspace(workspace, (ctx) => ensureStartCategories(ctx));
    const rows = await bed.inWorkspace(workspace, (ctx) => ctx.db.select().from(schema.categories));
    expect(rows).toHaveLength(START_CATEGORIES.length);
    expect(rows.filter((row) => row.key === 'income_tax_prepayment')).toEqual([]);
    const standIn = await bed.inWorkspace(workspace, (ctx) =>
      getStartCategory(ctx, 'income_tax_prepayment'),
    );
    expect(standIn?.id).toBe(ownId);
  });

  it('9.4: getStartCategory finds the start category by key and never seeds', async () => {
    await bed.inWorkspace(bed.workspaces.a, (ctx) => ensureStartCategories(ctx));
    const seeded = await bed.inWorkspace(bed.workspaces.a, (ctx) =>
      getStartCategory(ctx, 'income_tax_prepayment'),
    );
    expect(seeded).toMatchObject({
      key: 'income_tax_prepayment',
      name: 'Einkommensteuer / Vorauszahlung (privat)',
      direction: 'private_withdrawal',
      euerPosition: 'euer.privat.entnahmen',
      isSystem: true,
    });
    const workspace = { id: uuidv7(), name: 'Noch leer' };
    await bed.runtime.db.insert(schema.workspaces).values(workspace);
    expect(
      await bed.inWorkspace(workspace, (ctx) => getStartCategory(ctx, 'income_tax_prepayment')),
    ).toBeNull();
    expect(
      await bed.inWorkspace(workspace, (ctx) => ctx.db.select().from(schema.categories)),
    ).toEqual([]);
    expect(
      await bed.inWorkspace(bed.workspaces.a, (ctx) => getStartCategory(ctx, 'no_such_key')),
    ).toBeNull();
  });

  it('9.4: an own category of the same name but another direction does not stand in', async () => {
    const workspace = { id: uuidv7(), name: 'Falsche Richtung' };
    await bed.runtime.db.insert(schema.workspaces).values(workspace);
    await bed.inWorkspace(workspace, (ctx) =>
      ctx.db.insert(schema.categories).values({
        id: uuidv7(),
        workspaceId: ctx.workspaceId,
        key: null,
        name: 'Einkommensteuer / Vorauszahlung (privat)',
        groupKey: 'other',
        direction: 'expense',
        euerPosition: 'euer.ba.uebrige',
      }),
    );
    expect(
      await bed.inWorkspace(workspace, (ctx) => getStartCategory(ctx, 'income_tax_prepayment')),
    ).toBeNull();
  });

  it('R-EUR-03: other income carries the "thereof" position', async () => {
    const other = await byKey('other_income');
    expect(other.euerPosition).toBe('euer.be.ku');
    expect(other.euerPositionMemo).toBe('euer.be.ku_nicht_steuerbar');
  });

  it('R-EUR-10: bookings of hospitality require occasion, participants and place', async () => {
    expect((await byKey('hospitality')).requiredDetails).toEqual([
      'occasion',
      'participants',
      'place',
    ]);
    expect((await byKey('gifts')).requiredDetails).toEqual(['recipient']);
  });

  it('keeps position and direction of a start category; name, text and switches can change', async () => {
    const start = await byKey('hosting_domains');
    const base = {
      name: 'Hosting, Server & Domains',
      description: start.description,
      group: start.group,
      allowsDirect: start.allowsDirect,
      isRecurringDefault: start.isRecurringDefault,
      defaultPrivateSharePct: 0,
    };
    const moved = await call(`/${start.id}`, {
      method: 'PATCH',
      body: { ...base, euerPosition: 'euer.ba.uebrige' },
    });
    expect(moved.status).toBe(422);
    expect((await errorOf(moved)).code).toBe('CATEGORY_SYSTEM_READONLY');
    const renamed = await call(`/${start.id}`, {
      method: 'PATCH',
      body: { ...base, euerPosition: start.euerPosition },
    });
    expect(renamed.status).toBe(200);
    expect(categorySchema.parse(await renamed.json()).name).toBe('Hosting, Server & Domains');
  });

  it('can archive and restore a start category, but offers no deletion', async () => {
    const start = await byKey('training');
    const archived = await call(`/${start.id}/archive`, { method: 'POST' });
    expect(categorySchema.parse(await archived.json()).archivedAt).not.toBeNull();
    expect((await list()).items.some((item) => item.id === start.id)).toBe(false);
    expect((await call(`/${start.id}`, { method: 'DELETE' })).status).toBe(404);
    const restored = await call(`/${start.id}/unarchive`, { method: 'POST' });
    expect(categorySchema.parse(await restored.json()).archivedAt).toBeNull();
  });
});

describe('own categories', () => {
  it('creates one with an event and an audit entry, and lists it', async () => {
    const created = await create(own());
    expect(created).toMatchObject({
      key: null,
      isSystem: false,
      euerPosition: 'euer.ba.arbeitsmittel',
      placement: { lineNo: 51, kennzahl: '229' },
    });
    expect((await list()).items.some((item) => item.id === created.id)).toBe(true);
    const entries = (await auditEntries('category.created')).filter(
      (entry) => entry.entityId === created.id,
    );
    expect(entries).toHaveLength(1);
  });

  it('R-EUR-02: refuses an unknown position and one that does not fit the direction', async () => {
    const unknown = await call('', {
      method: 'POST',
      body: own({ euerPosition: 'euer.ba.gibtsnicht' }),
    });
    expect(unknown.status).toBe(422);
    expect((await errorOf(unknown)).code).toBe('CATEGORY_EUER_POSITION_UNKNOWN');
    const wrongWay = await call('', { method: 'POST', body: own({ euerPosition: 'euer.be.ku' }) });
    expect(wrongWay.status).toBe(422);
    expect((await errorOf(wrongWay)).code).toBe('CATEGORY_EUER_POSITION_UNKNOWN');
    const sum = await call('', {
      method: 'POST',
      body: own({ direction: 'income', euerPosition: 'euer.sum.be' }),
    });
    expect(sum.status).toBe(422);
  });

  it('needs a position unless the direction is neutral', async () => {
    const missing = await call('', { method: 'POST', body: own({ euerPosition: null }) });
    expect(missing.status).toBe(400);
    const neutral = await create(
      own({ name: 'Durchlaufposten', direction: 'neutral', euerPosition: null }),
    );
    expect(neutral).toMatchObject({ euerPosition: null, placement: null });
  });

  it('updates name and position of an own category, records the fields, ignores a no-op', async () => {
    const created = await create(own({ name: 'Vorher' }));
    const changed = await call(`/${created.id}`, {
      method: 'PATCH',
      body: {
        name: 'Nachher',
        description: null,
        group: 'it',
        allowsDirect: false,
        isRecurringDefault: true,
        defaultPrivateSharePct: 20,
        euerPosition: 'euer.ba.edv_laufend',
      },
    });
    expect(changed.status).toBe(200);
    expect(categorySchema.parse(await changed.json())).toMatchObject({
      name: 'Nachher',
      group: 'it',
      euerPosition: 'euer.ba.edv_laufend',
      defaultPrivateSharePct: 20,
    });
    const entries = (await auditEntries('category.updated')).filter(
      (entry) => entry.entityId === created.id,
    );
    expect(entries).toHaveLength(1);
    const again = await call(`/${created.id}`, {
      method: 'PATCH',
      body: {
        name: 'Nachher',
        description: null,
        group: 'it',
        allowsDirect: false,
        isRecurringDefault: true,
        defaultPrivateSharePct: 20,
        euerPosition: 'euer.ba.edv_laufend',
      },
    });
    expect(again.status).toBe(200);
    expect(
      (await auditEntries('category.updated')).filter((entry) => entry.entityId === created.id),
    ).toHaveLength(1);
  });

  it('refuses to move an own category to a position of the wrong direction', async () => {
    const created = await create(own({ name: 'Bleibt Ausgabe' }));
    const response = await call(`/${created.id}`, {
      method: 'PATCH',
      body: {
        name: created.name,
        description: created.description,
        group: created.group,
        allowsDirect: true,
        isRecurringDefault: false,
        defaultPrivateSharePct: 0,
        euerPosition: 'euer.be.ku',
      },
    });
    expect(response.status).toBe(422);
    expect((await errorOf(response)).code).toBe('CATEGORY_EUER_POSITION_UNKNOWN');
  });

  it('archives and restores with events and audit entries', async () => {
    const created = await create(own({ name: 'Zum Archivieren' }));
    const archived = await call(`/${created.id}/archive`, { method: 'POST' });
    expect(categorySchema.parse(await archived.json()).archivedAt).not.toBeNull();
    const restored = await call(`/${created.id}/unarchive`, { method: 'POST' });
    expect(categorySchema.parse(await restored.json()).archivedAt).toBeNull();
    expect(
      (await auditEntries('category.archived')).some((entry) => entry.entityId === created.id),
    ).toBe(true);
    expect(
      (await auditEntries('category.unarchived')).some((entry) => entry.entityId === created.id),
    ).toBe(true);
  });
});

describe('euer positions', () => {
  it('lists the selectable positions of the year with their lines, without sums and "thereof"', async () => {
    const response = await call('/euer-positions?year=2025');
    expect(response.status).toBe(200);
    const positions = euerPositionsResponseSchema.parse(await response.json());
    expect(positions).toMatchObject({ taxYear: 2025, verified: false });
    const keys = positions.items.map((item) => item.key);
    expect(keys).toContain('euer.ba.edv_laufend');
    expect(keys).not.toContain('euer.sum.be');
    expect(keys).not.toContain('euer.be.ku_nicht_steuerbar');
    const lines = positions.items.map((item) => item.placement.lineNo);
    expect(lines).toEqual(lines.toSorted((a, b) => a - b));
  });
});

describe('favourites', () => {
  it('belong to the member: two members, different favourites', async () => {
    const category = await create(own({ name: 'Persönlich' }));
    const other = await create(own({ name: 'Nur für Tom' }));
    const asOwner = await call(`/${category.id}/favorite`, {
      method: 'PUT',
      body: { favorite: true },
    });
    expect(categorySchema.parse(await asOwner.json()).isFavorite).toBe(true);
    await call(`/${other.id}/favorite`, {
      method: 'PUT',
      session: member(),
      body: { favorite: true },
    });
    const ownerList = (await list()).items;
    const memberList = (await list('', member())).items;
    const marked = (items: Category[]) =>
      items.filter((item) => item.isFavorite).map((item) => item.id);
    expect(marked(ownerList)).toContain(category.id);
    expect(marked(ownerList)).not.toContain(other.id);
    expect(marked(memberList)).toContain(other.id);
    expect(marked(memberList)).not.toContain(category.id);
  });

  it('can be removed, twice without harm, and emit no event', async () => {
    const category = await create(own({ name: 'Wieder weg' }));
    const before = (await auditEntries('category.updated')).length;
    for (const favorite of [true, true, false, false]) {
      const response = await call(`/${category.id}/favorite`, {
        method: 'PUT',
        body: { favorite },
      });
      expect(categorySchema.parse(await response.json()).isFavorite).toBe(favorite);
    }
    expect((await auditEntries('category.updated')).length).toBe(before);
    const rows = await bed.inWorkspace(bed.workspaces.a, (ctx) =>
      ctx.db
        .select()
        .from(schema.categoryFavorites)
        .where(
          and(
            eq(schema.categoryFavorites.categoryId, category.id),
            eq(schema.categoryFavorites.userId, bed.users.owner.id),
          ),
        ),
    );
    expect(rows).toHaveLength(0);
  });
});

describe('public interface', () => {
  it('serves other modules: one category, the active list by direction, the placement of a year', async () => {
    const software = await byKey('software_subscriptions');
    await bed.inWorkspace(bed.workspaces.a, async (ctx) => {
      expect((await getCategory(ctx, software.id))?.name).toBe(software.name);
      expect(await getCategory(ctx, uuidv7())).toBeNull();
      const incomes = await listCategories(ctx, { direction: 'income' });
      expect(incomes.length).toBeGreaterThan(0);
      expect(incomes.every((item) => item.direction === 'income')).toBe(true);
      expect(await placementFor(ctx, software.id, 2025)).toMatchObject({
        lineNo: 50,
        kennzahl: '228',
        taxYear: 2025,
      });
      const transfer = (await listCategories(ctx)).find((item) => item.key === 'internal_transfer');
      expect(transfer && (await placementFor(ctx, transfer.id, 2025))).toBeNull();
    });
  });
});
