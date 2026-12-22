// Acceptance of the settings against a real PostgreSQL: text templates, letterhead, units and
// the starting values – access, validation, change log, event and audit entry.
import {
  DEFAULT_LAYOUT_SETTINGS,
  DEFAULT_SMALL_BUSINESS_NOTICE,
  DEFAULT_UNITS,
  kernelEvents,
  layoutSettingsSchema,
  settingsChangesResponseSchema,
  TEXT_TEMPLATE_KINDS,
  textTemplateSchema,
  textTemplatesResponseSchema,
  unitsResponseSchema,
  type TextTemplate,
  type TextTemplateKind,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listAuditEntries } from '../../kernel/audit/audit-log.ts';
import { createHandlerIndex } from '../../kernel/bootstrap.ts';
import { deliverEvent } from '../../kernel/events/dispatcher.ts';
import { runAsSystem } from '../../kernel/ctx/unit-of-work.ts';
import { settingsModule } from './module.ts';
import { ensureDefaults } from './defaults/service.ts';
import { getLayoutSettings, getTextTemplate, listUnits } from './public.ts';
import { startSettingsBed, type SettingsBed } from './testing.ts';

let t: SettingsBed;

beforeAll(async () => {
  t = await startSettingsBed();
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

const owner = () => ({ session: t.sessions.owner });
const UNKNOWN_ID = '0190f1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5b';

const errorOf = async (response: Response) =>
  ((await response.json()) as { error: { code: string; details?: unknown } }).error;

const changes = async (area: string) =>
  settingsChangesResponseSchema.parse(
    await (await t.call('GET', `/changes?area=${area}&limit=200`, owner())).json(),
  ).items;

const outboxTypes = async (type: string): Promise<number> => {
  const rows = await runAsSystem(t.bed.runtime, 'test', (system) =>
    system.db.select().from(schema.outboxEvents),
  );
  return rows.filter((row) => row.type === type && row.workspaceId === t.bed.workspaces.a.id)
    .length;
};

const auditSummaries = async (entityType: string): Promise<string[]> => {
  await t.bed.settle();
  const page = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
    listAuditEntries(ctx, { entityType, limit: 100 }),
  );
  return page.items.map((entry) => entry.summary);
};

const templates = async (kind?: TextTemplateKind, session = t.sessions.owner) =>
  textTemplatesResponseSchema.parse(
    await (
      await t.call('GET', `/text-templates${kind ? `?kind=${kind}` : ''}`, { session })
    ).json(),
  ).items;

const createTemplate = async (body: unknown): Promise<TextTemplate> => {
  const response = await t.call('POST', '/text-templates', { ...owner(), body });
  expect(response.status).toBe(201);
  return textTemplateSchema.parse(await response.json());
};

describe('access (all routes of 1.1b)', () => {
  const routes: [string, string, 'read' | 'manage'][] = [
    ['GET', '/text-templates', 'read'],
    ['POST', '/text-templates', 'manage'],
    ['PATCH', `/text-templates/${UNKNOWN_ID}`, 'manage'],
    ['DELETE', `/text-templates/${UNKNOWN_ID}`, 'manage'],
    ['POST', `/text-templates/${UNKNOWN_ID}/default`, 'manage'],
    ['GET', '/layout', 'read'],
    ['PUT', '/layout', 'manage'],
    ['GET', '/units', 'read'],
    ['PUT', '/units', 'manage'],
  ];

  it.each(routes)('%s %s: without a session the answer is 401', async (method, path) => {
    expect((await t.call(method, path)).status).toBe(401);
  });

  it.each(routes.filter(([, , permission]) => permission === 'manage'))(
    '%s %s needs manage – a member gets 403',
    async (method, path) => {
      const response = await t.call(method, path, { session: t.sessions.member, body: {} });
      expect(response.status).toBe(403);
    },
  );

  it('a member and a read-only role read all three areas', async () => {
    for (const session of [t.sessions.member, t.sessions.readonly]) {
      for (const path of ['/text-templates', '/layout', '/units']) {
        expect((await t.call('GET', path, { session })).status).toBe(200);
      }
    }
  });
});

describe('starting values', () => {
  it('a new workspace has the units and exactly one default text per kind', async () => {
    const units = unitsResponseSchema.parse(await (await t.call('GET', '/units', owner())).json());
    expect(units.items.map((unit) => unit.label)).toEqual([...DEFAULT_UNITS]);

    const items = await templates();
    expect(items.map((item) => item.kind).sort()).toEqual([...TEXT_TEMPLATE_KINDS].sort());
    expect(items.every((item) => item.isDefault)).toBe(true);
    expect(items.find((item) => item.kind === 'small_business_notice')?.body).toBe(
      DEFAULT_SMALL_BUSINESS_NOTICE,
    );
    expect(items.find((item) => item.kind === 'mail_invoice')?.subject).toContain(
      '{{document.number}}',
    );
    expect(items.find((item) => item.kind === 'invoice_header')?.subject).toBeNull();
  });

  it('ensureDefaults adds nothing twice – also when called in parallel', async () => {
    const count = async () =>
      t.bed.inWorkspace(t.bed.workspaces.a, async (ctx) => ({
        units: (await ctx.db.select().from(schema.units)).length,
        templates: (await ctx.db.select().from(schema.textTemplates)).length,
      }));
    const before = await count();
    expect(before).toEqual({ units: DEFAULT_UNITS.length, templates: TEXT_TEMPLATE_KINDS.length });
    await Promise.all(
      Array.from({ length: 4 }, () =>
        t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => ensureDefaults(ctx)),
      ),
    );
    expect(await count()).toEqual(before);
  });

  it('the event workspace.created seeds a workspace that nobody has read yet', async () => {
    const workspace = t.bed.workspaces.b;
    await t.bed.inWorkspace(workspace, (ctx) =>
      ctx.emit(
        kernelEvents.WorkspaceCreated,
        { workspaceId: workspace.id },
        { entity: { type: 'workspace', id: workspace.id }, summary: 'Workspace angelegt' },
      ),
    );
    const [event] = await runAsSystem(t.bed.runtime, 'test', (system) =>
      system.db
        .select()
        .from(schema.outboxEvents)
        .where(eq(schema.outboxEvents.type, 'workspace.created')),
    );
    expect(event).toBeDefined();
    const result = await deliverEvent(t.bed.runtime, createHandlerIndex([settingsModule]), {
      eventId: event?.id,
      workspaceId: workspace.id,
      handler: 'settings.seed_defaults',
    });
    expect(result).toBe('delivered');
    const seeded = await t.bed.inWorkspace(workspace, async (ctx) => ({
      units: (await ctx.db.select().from(schema.units)).length,
      templates: (await ctx.db.select().from(schema.textTemplates)).length,
    }));
    expect(seeded).toEqual({ units: DEFAULT_UNITS.length, templates: TEXT_TEMPLATE_KINDS.length });
  });

  it('public.ts hands out the default text, the units and the letterhead', async () => {
    const notice = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      getTextTemplate(ctx, 'small_business_notice'),
    );
    expect(notice).toMatchObject({ isDefault: true, body: DEFAULT_SMALL_BUSINESS_NOTICE });
    const units = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => listUnits(ctx));
    expect(units.map((unit) => unit.label)).toEqual([...DEFAULT_UNITS]);
    const layout = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => getLayoutSettings(ctx));
    expect(layout.accentColor).toBe(DEFAULT_LAYOUT_SETTINGS.accentColor);
  });
});

describe('text templates', () => {
  it('filters by kind and rejects an unknown kind', async () => {
    expect(await templates('mail_reminder')).toHaveLength(1);
    expect((await t.call('GET', '/text-templates?kind=nonsense', owner())).status).toBe(400);
  });

  it('a mail template needs a subject, other kinds have none', async () => {
    const noSubject = await t.call('POST', '/text-templates', {
      ...owner(),
      body: { kind: 'mail_invoice', name: 'Ohne Betreff', subject: null, body: 'Text' },
    });
    expect(noSubject.status).toBe(400);
    expect(JSON.stringify((await errorOf(noSubject)).details)).toContain('subject');
    const withSubject = await t.call('POST', '/text-templates', {
      ...owner(),
      body: { kind: 'invoice_header', name: 'Mit Betreff', subject: 'Nein', body: 'Text' },
    });
    expect(withSubject.status).toBe(400);
  });

  it('creates a template that is no default; logs it, emits an event and an audit entry', async () => {
    const eventsBefore = await outboxTypes('settings.text_template_changed');
    const created = await createTemplate({
      kind: 'mail_invoice',
      name: 'Kurz',
      subject: 'Rechnung {{document.number}}',
      body: 'Anbei {{document.number}}.',
    });
    expect(created).toMatchObject({ kind: 'mail_invoice', name: 'Kurz', isDefault: false });
    expect((await changes('text_template')).map((entry) => entry.field)).toContain(
      'mail_invoice:Kurz',
    );
    expect(await outboxTypes('settings.text_template_changed')).toBe(eventsBefore + 1);
    expect(await auditSummaries('text_template')).toContain('Textvorlage Kurz angelegt');
  });

  it('changes a template, logs only the changed fields and refuses to change its kind', async () => {
    const created = await createTemplate({
      kind: 'invoice_footer',
      name: 'Zweitfassung',
      subject: null,
      body: 'Danke.',
    });
    const before = (await changes('text_template')).length;
    const response = await t.call('PATCH', `/text-templates/${created.id}`, {
      ...owner(),
      body: { kind: 'invoice_footer', name: 'Zweitfassung', subject: null, body: 'Vielen Dank.' },
    });
    expect(response.status).toBe(200);
    expect(textTemplateSchema.parse(await response.json()).body).toBe('Vielen Dank.');
    const entries = await changes('text_template');
    expect(entries.length).toBe(before + 1);
    expect(
      entries.find((entry) => entry.field === 'invoice_footer:Zweitfassung.body'),
    ).toMatchObject({
      field: 'invoice_footer:Zweitfassung.body',
      oldValue: 'Danke.',
      newValue: 'Vielen Dank.',
    });

    const kindChange = await t.call('PATCH', `/text-templates/${created.id}`, {
      ...owner(),
      body: { kind: 'invoice_header', name: 'Zweitfassung', subject: null, body: 'Vielen Dank.' },
    });
    expect(kindChange.status).toBe(400);

    // A save without a change leaves no entry.
    await t.call('PATCH', `/text-templates/${created.id}`, {
      ...owner(),
      body: { kind: 'invoice_footer', name: 'Zweitfassung', subject: null, body: 'Vielen Dank.' },
    });
    expect((await changes('text_template')).length).toBe(before + 1);
  });

  it('R-KU-02: a notice without § 19 and without "Kleinunternehmer" is refused, with it accepted', async () => {
    const [notice] = await templates('small_business_notice');
    if (!notice) throw new Error('no notice');
    const refused = await t.call('PATCH', `/text-templates/${notice.id}`, {
      ...owner(),
      body: {
        kind: 'small_business_notice',
        name: notice.name,
        subject: null,
        body: 'Umsatzsteuerfrei.',
      },
    });
    expect(refused.status).toBe(400);
    expect(JSON.stringify((await errorOf(refused)).details)).toContain('body');
    const refusedNew = await t.call('POST', '/text-templates', {
      ...owner(),
      body: { kind: 'small_business_notice', name: 'Neu', subject: null, body: 'Keine USt.' },
    });
    expect(refusedNew.status).toBe(400);

    const accepted = await t.call('PATCH', `/text-templates/${notice.id}`, {
      ...owner(),
      body: {
        kind: 'small_business_notice',
        name: notice.name,
        subject: null,
        body: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
      },
    });
    expect(accepted.status).toBe(200);
    const [after] = await templates('small_business_notice');
    expect(after?.body).toBe('Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.');
  });

  it('R-KU-02: the last notice cannot be deleted – TEXT_TEMPLATE_REQUIRED', async () => {
    const [notice] = await templates('small_business_notice');
    const response = await t.call('DELETE', `/text-templates/${notice?.id ?? ''}`, owner());
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe('TEXT_TEMPLATE_REQUIRED');
    expect(await templates('small_business_notice')).toHaveLength(1);
  });

  it('the default of a kind cannot be deleted; another template can', async () => {
    const [standard] = await templates('correction_header');
    const refused = await t.call('DELETE', `/text-templates/${standard?.id ?? ''}`, owner());
    expect((await errorOf(refused)).code).toBe('TEXT_TEMPLATE_REQUIRED');

    const extra = await createTemplate({
      kind: 'correction_header',
      name: 'Zum Löschen',
      subject: null,
      body: 'Korrektur.',
    });
    const deleted = await t.call('DELETE', `/text-templates/${extra.id}`, owner());
    expect(deleted.status).toBe(204);
    expect((await templates('correction_header')).map((item) => item.name)).toEqual(['Standard']);
    expect(await auditSummaries('text_template')).toContain('Textvorlage Zum Löschen gelöscht');
  });

  it('makes a template the default; the old one loses the mark in the same step', async () => {
    const extra = await createTemplate({
      kind: 'mail_correction',
      name: 'Alternative',
      subject: 'Korrektur',
      body: 'Anbei die Korrektur.',
    });
    const response = await t.call('POST', `/text-templates/${extra.id}/default`, owner());
    expect(response.status).toBe(200);
    expect(textTemplateSchema.parse(await response.json()).isDefault).toBe(true);
    const list = await templates('mail_correction');
    expect(list.filter((item) => item.isDefault).map((item) => item.name)).toEqual(['Alternative']);
    const fields = (await changes('text_template')).map((entry) => entry.field);
    expect(fields).toContain('mail_correction:Alternative.isDefault');
    expect(fields).toContain('mail_correction:Standard.isDefault');
    // The previous default can now be deleted, the new one cannot.
    const old = list.find((item) => item.name === 'Standard');
    expect((await t.call('DELETE', `/text-templates/${old?.id ?? ''}`, owner())).status).toBe(204);
    // The route of the contract's comment works as well.
    const again = await t.call('POST', `/text-templates/${extra.id}/make-default`, owner());
    expect(again.status).toBe(200);
  });

  it('exactly one default per kind – also when several are made default at the same time', async () => {
    const created = await Promise.all(
      ['Eins', 'Zwei', 'Drei', 'Vier'].map((name) =>
        createTemplate({
          kind: 'mail_reminder',
          name,
          subject: 'Erinnerung',
          body: `Text ${name}`,
        }),
      ),
    );
    const responses = await Promise.all(
      created.map((template) => t.call('POST', `/text-templates/${template.id}/default`, owner())),
    );
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200, 200]);
    const list = await templates('mail_reminder');
    expect(list.filter((item) => item.isDefault)).toHaveLength(1);
    expect(list).toHaveLength(5);
  });

  it("workspace B sees nothing of A and cannot touch A's template: 404", async () => {
    const [mine] = await templates('invoice_header');
    const other = await t.call('PATCH', `/text-templates/${mine?.id ?? ''}`, {
      session: t.sessions.ownerB,
      body: { kind: 'invoice_header', name: 'Fremd', subject: null, body: 'Fremd' },
    });
    expect(other.status).toBe(404);
    expect(
      (await t.call('DELETE', `/text-templates/${mine?.id ?? ''}`, { session: t.sessions.ownerB }))
        .status,
    ).toBe(404);
    expect(
      (
        await t.call('POST', `/text-templates/${mine?.id ?? ''}/default`, {
          session: t.sessions.ownerB,
        })
      ).status,
    ).toBe(404);
    expect(await templates('invoice_header', t.sessions.ownerB)).not.toContainEqual(
      expect.objectContaining({ id: mine?.id }),
    );
  });

  it('rejects a template without text and an over-long name', async () => {
    const empty = await t.call('POST', '/text-templates', {
      ...owner(),
      body: { kind: 'invoice_header', name: 'Leer', subject: null, body: '   ' },
    });
    expect(empty.status).toBe(400);
    const long = await t.call('POST', '/text-templates', {
      ...owner(),
      body: { kind: 'invoice_header', name: 'x'.repeat(121), subject: null, body: 'Text' },
    });
    expect(long.status).toBe(400);
  });
});

describe('letterhead', () => {
  it('answers with the defaults before the first save', async () => {
    const layout = layoutSettingsSchema.parse(
      await (await t.call('GET', '/layout', owner())).json(),
    );
    expect(layout).toMatchObject({ ...DEFAULT_LAYOUT_SETTINGS, updatedAt: null });
  });

  it('rejects a colour that is not #rrggbb and an unknown position', async () => {
    for (const patch of [
      { accentColor: 'red' },
      { accentColor: '#ABCDEF' },
      { logoPosition: 'top' },
    ]) {
      const response = await t.call('PUT', '/layout', {
        ...owner(),
        body: { ...DEFAULT_LAYOUT_SETTINGS, ...patch },
      });
      expect(response.status).toBe(400);
    }
  });

  it('saves, logs only what changed, emits an event and an audit entry', async () => {
    const eventsBefore = await outboxTypes('settings.layout_updated');
    const response = await t.call('PUT', '/layout', {
      ...owner(),
      body: {
        ...DEFAULT_LAYOUT_SETTINGS,
        logoPosition: 'right',
        accentColor: '#334455',
        foldMarks: true,
      },
    });
    expect(response.status).toBe(200);
    const saved = layoutSettingsSchema.parse(await response.json());
    expect(saved).toMatchObject({ logoPosition: 'right', accentColor: '#334455', foldMarks: true });
    expect(saved.updatedAt).not.toBeNull();
    const entries = await changes('layout');
    expect(entries.map((entry) => entry.field).sort()).toEqual([
      'accentColor',
      'foldMarks',
      'logoPosition',
    ]);
    expect(entries.find((entry) => entry.field === 'logoPosition')).toMatchObject({
      oldValue: 'Links',
      newValue: 'Rechts',
    });
    expect(await outboxTypes('settings.layout_updated')).toBe(eventsBefore + 1);
    expect(await auditSummaries('layout_settings')).toContain('Briefpapier geändert');
  });

  it('a save without a change adds neither a log entry nor an event', async () => {
    const logBefore = (await changes('layout')).length;
    const eventsBefore = await outboxTypes('settings.layout_updated');
    await t.call('PUT', '/layout', {
      ...owner(),
      body: {
        ...DEFAULT_LAYOUT_SETTINGS,
        logoPosition: 'right',
        accentColor: '#334455',
        foldMarks: true,
      },
    });
    expect((await changes('layout')).length).toBe(logBefore);
    expect(await outboxTypes('settings.layout_updated')).toBe(eventsBefore);
  });

  it('keeps workspace B on the defaults', async () => {
    const layout = layoutSettingsSchema.parse(
      await (await t.call('GET', '/layout', { session: t.sessions.ownerB })).json(),
    );
    expect(layout.logoPosition).toBe('left');
  });
});

describe('units', () => {
  const list = async (session = t.sessions.owner) =>
    unitsResponseSchema.parse(await (await t.call('GET', '/units', { session })).json()).items;
  const put = (items: { id?: string; label: string }[], session = t.sessions.owner) =>
    t.call('PUT', '/units', { session, body: { items } });

  it('rejects duplicate labels (also in another case), empty labels and too many entries', async () => {
    expect((await put([{ label: 'Stück' }, { label: 'stück' }])).status).toBe(400);
    expect((await put([{ label: '  ' }])).status).toBe(400);
    expect((await put(Array.from({ length: 51 }, (_, i) => ({ label: `E${i}` })))).status).toBe(
      400,
    );
  });

  it('refuses the ID of another workspace like an unknown one: 404, and nothing changes', async () => {
    const before = await list();
    const foreign = (await list(t.sessions.ownerB))[0];
    expect((await put([{ id: foreign?.id ?? UNKNOWN_ID, label: 'Fremd' }])).status).toBe(404);
    expect((await put([{ id: UNKNOWN_ID, label: 'Unbekannt' }])).status).toBe(404);
    expect(await list()).toEqual(before);
  });

  it('reorders, renames, swaps labels, adds and removes in one step', async () => {
    const before = await list();
    const [piece, hours, days, month, flat, km] = before;
    if (!piece || !hours || !days || !month || !flat || !km) throw new Error('units missing');
    const response = await put([
      { id: days.id, label: 'Stunden' }, // takes the label of `hours`
      { id: hours.id, label: 'Tage' }, // takes the label of `days`
      { label: 'Seite' },
      { id: piece.id, label: 'Stück' },
      { id: month.id, label: 'Monate' },
    ]);
    expect(response.status).toBe(200);
    const after = unitsResponseSchema.parse(await response.json()).items;
    expect(after.map((unit) => unit.label)).toEqual([
      'Stunden',
      'Tage',
      'Seite',
      'Stück',
      'Monate',
    ]);
    expect(after[0]?.id).toBe(days.id);
    expect(after[1]?.id).toBe(hours.id);
    expect((await list()).map((unit) => unit.label)).toEqual(after.map((unit) => unit.label));
    const entry = (await changes('units')).find((item) => item.field === 'units');
    expect(entry).toMatchObject({
      field: 'units',
      oldValue: 'Stück, Stunden, Tage, Monat, pauschal, km',
      newValue: 'Stunden, Tage, Seite, Stück, Monate',
    });
    expect(await outboxTypes('settings.units_changed')).toBe(1);
    expect(await auditSummaries('units')).toContain('Einheiten geändert');
  });

  it('removing the default unit empties default_unit_id of the company and logs it', async () => {
    const current = await list();
    const target = current[0];
    if (!target) throw new Error('no unit');
    const saved = await t.call('PUT', '/company', {
      ...owner(),
      body: {
        name: 'Nordlicht Webstudio',
        nameAddition: null,
        owner: 'Jana Petersen',
        legalForm: null,
        street: 'Beispielweg 1',
        zip: '24103',
        city: 'Kiel',
        country: 'DE',
        phone: null,
        email: 'kontakt@billjack.example',
        website: null,
        taxNumber: '12/345/67890',
        vatId: null,
        defaultPaymentTermDays: 14,
        defaultUnitId: target.id,
        writeoffLimitCents: 100,
        coverageGapDays: 10,
        staleImportDays: 14,
        ownPrivateIbans: [],
      },
    });
    expect(saved.status).toBe(200);
    expect((await put(current.slice(1))).status).toBe(200);
    const profile = (await (await t.call('GET', '/company', owner())).json()) as {
      defaultUnitId: string | null;
    };
    expect(profile.defaultUnitId).toBeNull();
    const logged = (await changes('company')).filter((entry) => entry.field === 'defaultUnitId');
    expect(logged.find((entry) => entry.newValue === null)).toMatchObject({
      field: 'defaultUnitId',
      oldValue: target.label,
      newValue: null,
    });
    // The log names the unit; an id would tell the reader nothing.
    expect(logged.find((entry) => entry.oldValue === null)).toMatchObject({
      field: 'defaultUnitId',
      newValue: target.label,
    });
  });

  it('a save without a change adds neither a log entry nor an event', async () => {
    const current = await list();
    const logBefore = (await changes('units')).length;
    const eventsBefore = await outboxTypes('settings.units_changed');
    expect((await put(current.map(({ id, label }) => ({ id, label })))).status).toBe(200);
    expect((await changes('units')).length).toBe(logBefore);
    expect(await outboxTypes('settings.units_changed')).toBe(eventsBefore);
  });

  it('a list emptied on purpose stays empty – the defaults come back only for a workspace that never had units', async () => {
    expect((await put([])).status).toBe(200);
    expect(await list()).toEqual([]);
    expect(await list()).toEqual([]);
  });

  it('keeps workspace B apart', async () => {
    expect((await list(t.sessions.ownerB)).map((unit) => unit.label)).toEqual([...DEFAULT_UNITS]);
  });
});
