// Acceptance of products – products: search, price in cents (R-GELD-01), numbers
// (R-NUM-01/02), archiving (PRD-04), events and audit entries, access and isolation.
import {
  productListResponseSchema,
  productSchema,
  type CreateProductRequest,
  type Product,
} from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { asc, eq } from 'drizzle-orm';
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
import { catalogModule } from './module.ts';
import { getProduct, searchProducts } from './public.ts';
import * as repo from './repo.ts';
import { createProduct } from './service.ts';

let bed: Testbed;
let app: ReturnType<typeof composeApp<readonly [typeof catalogModule]>>;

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
    [catalogModule],
  );
  await bed.inWorkspace(bed.workspaces.a, (ctx) =>
    numbering.change(ctx, 'product', { format: 'P-%NUMBER', nextValue: 2000 }),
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
  return app.request(`/api/v1/products${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const product = (overrides: Partial<CreateProductRequest> = {}): CreateProductRequest => ({
  kind: 'service',
  name: 'Website-Pflege',
  description: 'Inhaltspflege und Updates nach Aufwand',
  unit: 'Stunden',
  priceCents: 8550,
  internalNote: null,
  ...overrides,
});

async function create(input: CreateProductRequest, session = owner()): Promise<Product> {
  const response = await call('', { method: 'POST', session, body: input });
  expect(response.status).toBe(201);
  return productSchema.parse(await response.json());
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

const list = async (query: string, session = owner()) =>
  productListResponseSchema.parse(await (await call(`?${query}`, { session })).json());

describe('access and isolation', () => {
  it('answers 401 without a session on every route', async () => {
    const id = uuidv7();
    const attempts = [
      call('', { session: null }),
      call('', { method: 'POST', session: null, body: product() }),
      call(`/${id}`, { session: null }),
      call(`/${id}`, { method: 'PATCH', session: null, body: { ...product(), number: null } }),
      call(`/${id}/archive`, { method: 'POST', session: null }),
      call(`/${id}/unarchive`, { method: 'POST', session: null }),
    ];
    for (const response of await Promise.all(attempts)) expect(response.status).toBe(401);
  });

  it('lets readonly read and refuses every change with 403', async () => {
    const created = await create(product({ name: 'Leseprobe' }));
    const session = readonlyUser();
    expect((await call('', { session })).status).toBe(200);
    expect((await call(`/${created.id}`, { session })).status).toBe(200);
    const attempts = [
      call('', { method: 'POST', session, body: product() }),
      call(`/${created.id}`, {
        method: 'PATCH',
        session,
        body: { ...product(), number: created.number },
      }),
      call(`/${created.id}/archive`, { method: 'POST', session }),
      call(`/${created.id}/unarchive`, { method: 'POST', session }),
    ];
    for (const response of await Promise.all(attempts)) expect(response.status).toBe(403);
  });

  it('answers 404 for a product of another workspace – on every route', async () => {
    const created = await create(product({ name: 'Fremdzugriff' }));
    const session = otherWorkspace();
    const attempts = [
      call(`/${created.id}`, { session }),
      call(`/${created.id}`, {
        method: 'PATCH',
        session,
        body: { ...product(), number: null },
      }),
      call(`/${created.id}/archive`, { method: 'POST', session }),
      call(`/${created.id}/unarchive`, { method: 'POST', session }),
    ];
    for (const response of await Promise.all(attempts)) expect(response.status).toBe(404);
    expect((await list('', session)).items).toEqual([]);
    expect(
      await bed.inWorkspace(bed.workspaces.b, (ctx) => getProduct(ctx, created.id)),
    ).toBeNull();
    expect(
      await bed.inWorkspace(bed.workspaces.b, (ctx) =>
        searchProducts(ctx, { q: 'fremdzugriff', limit: 10 }),
      ),
    ).toEqual([]);
  });

  it('answers 404 for an unknown ID and 400 for a malformed one', async () => {
    expect((await call(`/${uuidv7()}`)).status).toBe(404);
    expect((await call('/kein-id')).status).toBe(400);
  });
});

describe('create and read', () => {
  it('creates a product with the next number, builds the search text, emits event and audit entry', async () => {
    const created = await create(product({ name: 'Wartung Basic', description: 'Monatlich' }));
    expect(created.number).toMatch(/^P-\d+$/);
    expect(created).toMatchObject({ kind: 'service', unit: 'Stunden', priceCents: 8550 });
    expect(created.archivedAt).toBeNull();
    expect(productSchema.parse(await (await call(`/${created.id}`)).json())).toEqual(created);

    const row = await bed.inWorkspace(bed.workspaces.a, (ctx) => repo.findRow(ctx, created.id));
    expect(row?.searchText).toBe(`wartung basic ${created.number?.toLowerCase()} monatlich`);
    const entries = (await events('product.created')).filter((e) => e.entityId === created.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.summary).toContain('Wartung Basic');
  });

  it('refuses incomplete input with 400 and field paths, and stores nothing', async () => {
    const before = (await list('limit=200')).items.length;
    const cases: [unknown, string][] = [
      [{ ...product(), name: '' }, 'name'],
      [{ ...product(), kind: 'bundle' }, 'kind'],
      [{ ...product(), priceCents: undefined }, 'priceCents'],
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
    expect((await list('limit=200')).items.length).toBe(before);
  });

  it('has no delete route', async () => {
    const created = await create(product({ name: 'Bleibt' }));
    expect((await call(`/${created.id}`, { method: 'DELETE' })).status).toBe(404);
  });
});

describe('price (R-GELD-01)', () => {
  it('R-GELD-01: stores the price as integer cents and returns it unchanged', async () => {
    const created = await create(product({ name: 'Cent-Genau', priceCents: 8550 }));
    expect(created.priceCents).toBe(8550);
    const row = await bed.inWorkspace(bed.workspaces.a, (ctx) => repo.findRow(ctx, created.id));
    expect(row?.priceCents).toBe(8550);
    expect(Number.isInteger(row?.priceCents)).toBe(true);
    // A free product is allowed.
    expect((await create(product({ name: 'Gratis', priceCents: 0 }))).priceCents).toBe(0);
  });

  it('R-GELD-01: refuses negative and fractional cents on create and update', async () => {
    const created = await create(product({ name: 'Preisprobe' }));
    for (const priceCents of [-1, 85.5, 0.1]) {
      const post = await call('', { method: 'POST', body: product({ priceCents }) });
      expect(post.status).toBe(400);
      const patch = await call(`/${created.id}`, {
        method: 'PATCH',
        body: { ...product({ priceCents }), number: created.number },
      });
      expect(patch.status).toBe(400);
    }
    expect(productSchema.parse(await (await call(`/${created.id}`)).json()).priceCents).toBe(8550);
  });
});

describe('numbers', () => {
  it('R-NUM-01/02: parallel creations get distinct, consecutive numbers', async () => {
    const created = await Promise.all(
      Array.from({ length: 8 }, (_, index) => create(product({ name: `Parallel ${index}` }))),
    );
    const values = created.map((p) => Number(p.number?.slice(2))).sort((a, b) => a - b);
    expect(new Set(values).size).toBe(8);
    expect(values.at(-1)! - values[0]!).toBe(7);
  });

  it('R-NUM-01/02: a failed creation consumes no number', async () => {
    const before = await bed.inWorkspace(bed.workspaces.a, (ctx) => numbering.get(ctx, 'product'));
    await expect(
      bed.inWorkspace(bed.workspaces.a, async (ctx) => {
        await createProduct(ctx, product({ name: 'Abbruch' }));
        throw new Error('rolled back after the number was taken');
      }),
    ).rejects.toThrow('rolled back');
    const after = await bed.inWorkspace(bed.workspaces.a, (ctx) => numbering.get(ctx, 'product'));
    expect(after?.nextValue).toBe(before?.nextValue);
    expect((await create(product({ name: 'Danach' }))).number).toBe(`P-${before?.nextValue}`);
  });

  it('PRODUCT_NUMBER_TAKEN: refuses a manual number that exists, on create and on update', async () => {
    const first = await create(product({ name: 'Erstes', number: 'LEI-7' }));
    expect(first.number).toBe('LEI-7');
    const duplicate = await call('', {
      method: 'POST',
      body: product({ name: 'Zweites', number: 'LEI-7' }),
    });
    expect(duplicate.status).toBe(409);
    expect((await errorOf(duplicate)).code).toBe('PRODUCT_NUMBER_TAKEN');

    const other = await create(product({ name: 'Drittes' }));
    const update = await call(`/${other.id}`, {
      method: 'PATCH',
      body: { ...product({ name: 'Drittes' }), number: 'LEI-7' },
    });
    expect(update.status).toBe(409);
    expect((await errorOf(update)).code).toBe('PRODUCT_NUMBER_TAKEN');
    // The number of the product itself is no clash.
    const same = await call(`/${first.id}`, {
      method: 'PATCH',
      body: { ...product({ name: 'Erstes' }), number: 'LEI-7' },
    });
    expect(same.status).toBe(200);
  });

  it('allows several products without a number', async () => {
    const a = await create(product({ name: 'OhneA', number: null }));
    const b = await create(product({ name: 'OhneB', number: null }));
    expect([a.number, b.number]).toEqual([null, null]);
  });

  it('a workspace that never changed its range starts with the default number', async () => {
    const response = await call('', {
      method: 'POST',
      session: otherWorkspace(),
      body: product({ name: 'Ohne Kreis' }),
    });
    expect(response.status).toBe(201);
    expect(productSchema.parse(await response.json()).number).toBe('P-1001');
  });
});

describe('update', () => {
  it('replaces the whole record, keeps the search text current, emits product.updated without free texts', async () => {
    const created = await create(product({ name: 'Alt', description: 'Altes Wort' }));
    const response = await call(`/${created.id}`, {
      method: 'PATCH',
      body: {
        ...product({
          name: 'Neu',
          kind: 'article',
          priceCents: 9000,
          description: 'Geheimer Hinweis',
          internalNote: 'Nur intern',
        }),
        number: created.number,
      },
    });
    expect(response.status).toBe(200);
    const updated = productSchema.parse(await response.json());
    expect(updated).toMatchObject({ name: 'Neu', kind: 'article', priceCents: 9000 });
    const row = await bed.inWorkspace(bed.workspaces.a, (ctx) => repo.findRow(ctx, created.id));
    expect(row?.searchText).toContain('geheimer hinweis');
    expect(row?.searchText).not.toContain('altes wort');
    const entries = (await events('product.updated')).filter((e) => e.entityId === created.id);
    expect(entries).toHaveLength(1);
    expect(JSON.stringify(entries[0]?.diff)).toContain('priceCents');
    expect(JSON.stringify(entries[0]?.diff)).not.toContain('Geheimer');
    expect(JSON.stringify(entries[0]?.diff)).not.toContain('Nur intern');
  });

  it('writes no event when nothing changed', async () => {
    const created = await create(product({ name: 'Unverändert' }));
    const before = (await events('product.updated')).length;
    const response = await call(`/${created.id}`, {
      method: 'PATCH',
      body: { ...product({ name: 'Unverändert' }), number: created.number },
    });
    expect(response.status).toBe(200);
    expect((await events('product.updated')).length).toBe(before);
  });
});

describe('archiving (PRD-04)', () => {
  it('hides archived products from list and search, keeps them readable and can restore them', async () => {
    const created = await create(product({ name: 'Archivprobe' }));
    const archive = await call(`/${created.id}/archive`, { method: 'POST' });
    expect(archive.status).toBe(200);
    expect(productSchema.parse(await archive.json()).archivedAt).not.toBeNull();

    const ids = async (query: string) =>
      (await list(`q=archivprobe${query}`)).items.map((i) => i.id);
    expect(await ids('')).toEqual([]);
    expect(await ids('&archived=include')).toEqual([created.id]);
    expect(await ids('&archived=only')).toEqual([created.id]);
    expect(
      await bed.inWorkspace(bed.workspaces.a, (ctx) =>
        searchProducts(ctx, { q: 'archivprobe', limit: 10 }),
      ),
    ).toEqual([]);
    expect((await call(`/${created.id}`)).status).toBe(200);
    expect(
      await bed.inWorkspace(bed.workspaces.a, (ctx) => getProduct(ctx, created.id)),
    ).not.toBeNull();

    const restore = await call(`/${created.id}/unarchive`, { method: 'POST' });
    expect(productSchema.parse(await restore.json()).archivedAt).toBeNull();
    expect(await ids('')).toEqual([created.id]);

    expect((await events('product.archived')).some((e) => e.entityId === created.id)).toBe(true);
    expect((await events('product.unarchived')).some((e) => e.entityId === created.id)).toBe(true);
  });
});

describe('list and search (PRD-02)', () => {
  it('finds over name, number and description, every word must occur', async () => {
    const a = await create(
      product({ name: 'Logo-Entwurf', number: 'GRA-1', description: 'Drei Varianten, Vektor' }),
    );
    const b = await create(
      product({ name: 'Visitenkarten', kind: 'article', number: 'GRA-2', description: 'Vektor' }),
    );
    expect((await list('q=logo')).items.map((i) => i.id)).toEqual([a.id]);
    expect((await list('q=gra-2')).items.map((i) => i.id)).toEqual([b.id]);
    expect((await list('q=vektor&sort=name')).items.map((i) => i.id)).toEqual([a.id, b.id]);
    expect((await list('q=vektor+varianten')).items.map((i) => i.id)).toEqual([a.id]);
    expect((await list('q=vektor+nichtda')).items).toEqual([]);
    // Special characters are searched literally.
    expect((await list('q=%25')).items).toEqual([]);
    expect((await list('q=_')).items).toEqual([]);
    // Filter by kind.
    expect((await list('q=vektor&kind=article')).items.map((i) => i.id)).toEqual([b.id]);
    expect(
      await bed.inWorkspace(bed.workspaces.a, async (ctx) =>
        (await searchProducts(ctx, { q: 'GRA vektor', limit: 10 })).map((p) => p.id),
      ),
    ).toEqual([a.id, b.id]);
  });

  it('sorts by name, number and price, in both directions', async () => {
    for (const [name, priceCents] of [
      ['Sortprobe C', 100],
      ['Sortprobe A', 30000],
      ['Sortprobe B', 100],
    ] as const) {
      await create(product({ name, priceCents }));
    }
    const items = async (sort: string) => (await list(`q=sortprobe&limit=200&sort=${sort}`)).items;
    const names = (await items('name')).map((i) => i.name);
    expect(names).toEqual(['Sortprobe A', 'Sortprobe B', 'Sortprobe C']);
    expect((await items('-name')).map((i) => i.name)).toEqual([...names].reverse());
    const prices = (await items('price')).map((i) => i.priceCents);
    expect(prices).toEqual([100, 100, 30000]);
    expect((await items('-price')).map((i) => i.priceCents)).toEqual([30000, 100, 100]);
    const numbers = (await items('number')).map((i) => i.number ?? '');
    expect(numbers).toEqual([...numbers].sort());
    expect((await items('-number')).map((i) => i.number ?? '')).toEqual([...numbers].reverse());
  });

  it('pages through every product exactly once in every sorting', async () => {
    for (let index = 0; index < 7; index += 1) {
      await create(product({ name: 'Seitenprobe', priceCents: (index % 3) * 100 }));
    }
    for (const sort of ['name', '-name', 'number', '-number', 'price', '-price']) {
      const seen: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await list(
          `q=seitenprobe&limit=3&sort=${sort}${cursor ? `&cursor=${cursor}` : ''}`,
        );
        seen.push(...page.items.map((item) => item.id));
        cursor = page.nextCursor;
      } while (cursor);
      expect(seen).toHaveLength(7);
      expect(new Set(seen).size).toBe(7);
    }
  });

  it('refuses a cursor of another sorting or a broken one', async () => {
    expect((await call('?cursor=kaputt')).status).toBe(400);
    const page = await list('limit=1');
    expect(page.nextCursor).toBeDefined();
    expect((await call(`?limit=1&sort=-name&cursor=${page.nextCursor}`)).status).toBe(400);
    const forged = Buffer.from(JSON.stringify({ s: 'price', v: "1'; drop", i: uuidv7() })).toString(
      'base64url',
    );
    expect((await call(`?sort=price&cursor=${forged}`)).status).toBe(400);
  });
});
