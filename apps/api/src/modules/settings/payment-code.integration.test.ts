// R-PAY-01 against a real PostgreSQL: "GiroCode auf Rechnungen drucken" in the letterhead
// settings – on by default, changed with the letterhead (`manage`), logged like every other field,
// and kept when a client sends the letterhead without it.
import {
  DEFAULT_LAYOUT_SETTINGS,
  layoutSettingsSchema,
  settingsChangesResponseSchema,
} from '@billjack/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getLayoutSettings } from './public.ts';
import { startSettingsBed, type SettingsBed } from './testing.ts';

let t: SettingsBed;

beforeAll(async () => {
  t = await startSettingsBed();
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

const owner = () => ({ session: t.sessions.owner });

const { paymentCode: _default, ...letterhead } = DEFAULT_LAYOUT_SETTINGS;

const read = async (session = t.sessions.owner) =>
  layoutSettingsSchema.parse(await (await t.call('GET', '/layout', { session })).json());

const paymentCodeChanges = async () =>
  settingsChangesResponseSchema
    .parse(await (await t.call('GET', '/changes?area=layout&limit=200', owner())).json())
    .items.filter((entry) => entry.field === 'paymentCode');

describe('R-PAY-01: the GiroCode setting', () => {
  it('is on before the first save', async () => {
    expect((await read()).paymentCode).toBe(true);
    expect(DEFAULT_LAYOUT_SETTINGS.paymentCode).toBe(true);
  });

  it('is switched off with the letterhead and logged as a change', async () => {
    const response = await t.call('PUT', '/layout', {
      ...owner(),
      body: { ...letterhead, paymentCode: false },
    });
    expect(response.status).toBe(200);
    expect(layoutSettingsSchema.parse(await response.json()).paymentCode).toBe(false);
    expect(await paymentCodeChanges()).toMatchObject([{ oldValue: 'Ja', newValue: 'Nein' }]);
    expect(
      (await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => getLayoutSettings(ctx))).paymentCode,
    ).toBe(false);
  });

  it('stays as it is when the letterhead is saved without it', async () => {
    const response = await t.call('PUT', '/layout', {
      ...owner(),
      body: { ...letterhead, foldMarks: true },
    });
    expect(response.status).toBe(200);
    expect(layoutSettingsSchema.parse(await response.json())).toMatchObject({
      foldMarks: true,
      paymentCode: false,
    });
    expect(await paymentCodeChanges()).toHaveLength(1);
  });

  it('refuses a value that is no boolean', async () => {
    const response = await t.call('PUT', '/layout', {
      ...owner(),
      body: { ...letterhead, paymentCode: 'ja' },
    });
    expect(response.status).toBe(400);
  });

  it('needs `manage`: read-only and members are refused', async () => {
    for (const session of [t.sessions.readonly, t.sessions.member]) {
      const response = await t.call('PUT', '/layout', {
        session,
        body: { ...letterhead, paymentCode: true },
      });
      expect(response.status).toBe(403);
    }
    expect((await read()).paymentCode).toBe(false);
  });

  it('belongs to its workspace: B stays on', async () => {
    expect((await read(t.sessions.ownerB)).paymentCode).toBe(true);
  });
});
