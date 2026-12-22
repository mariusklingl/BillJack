// Key change (docs/security.md §5): after a new master key version is
// added, `reseal` seals every stored secret of every workspace with it; then the old version can
// be removed and everything stays readable. Invented keys and values only.
import { randomBytes } from 'node:crypto';
import { DEFAULT_AI_MODEL } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SecretKeyring, SecretUnreadableError } from './kernel/crypto/keyring.ts';
import { formatResealSummary, resealAll } from './kernel/crypto/reseal.ts';
import { startTestbed, TEST_SECRET_KEY, type Testbed } from './kernel/testing/testbed.ts';
import type { KernelRuntime } from './kernel/runtime.ts';
import { sealedSecretHolders } from './modules/index.ts';

// The purposes the modules seal with (their own constants; a wrong one makes a secret unreadable,
// which these tests would notice).
const SMTP_PURPOSE = 'mail_account.smtp';
const IMAP_PURPOSE = 'mail_account.imap';
const KEY_PURPOSE = 'ai.api_key';
const WEBHOOK_SECRET_PURPOSE = 'webhook.signing';

const KEY_V2 = randomBytes(32);

let t: Testbed;
/** Before the change: version 1 only (the testbed's keyring). */
let v1: KernelRuntime;
/** During: both versions, the new one seals. */
let both: KernelRuntime;
/** After: version 1 removed. */
let v2: KernelRuntime;

const withKeys = (keys: [number, Uint8Array][]): KernelRuntime => ({
  ...t.runtime,
  keyring: new SecretKeyring(new Map(keys)),
});

interface Stored {
  readonly workspaceId: string;
  readonly accountId: string;
  readonly settingsId: string;
  readonly webhookId: string;
  readonly deletedWebhookId: string;
}

const PLAIN = {
  smtp: 'smtp-passwort-erfunden',
  imap: 'imap-passwort-erfunden',
  ai: 'sk-erfunden-0000-abcd',
  webhook: 'whsec_erfunden_signatur',
};

/** One secret of every kind, sealed with version 1, as the modules store them. */
async function storeSecrets(workspaceId: string): Promise<Stored> {
  const seal = (purpose: string, value: string) => v1.keyring.seal(workspaceId, purpose, value);
  const smtp = seal(SMTP_PURPOSE, PLAIN.smtp);
  const imap = seal(IMAP_PURPOSE, PLAIN.imap);
  const ai = seal(KEY_PURPOSE, PLAIN.ai);
  const hook = seal(WEBHOOK_SECRET_PURPOSE, PLAIN.webhook);
  const gone = seal(WEBHOOK_SECRET_PURPOSE, 'whsec_erfunden_geloescht');
  const ids = {
    accountId: uuidv7(),
    settingsId: uuidv7(),
    webhookId: uuidv7(),
    deletedWebhookId: uuidv7(),
  };
  const workspace = { id: workspaceId, name: 'Test' };
  await t.inWorkspace(workspace, async (ctx) => {
    await ctx.db.insert(schema.mailAccounts).values({
      id: ids.accountId,
      workspaceId,
      fromName: 'Nordlicht Webstudio',
      fromEmail: 'post@billjack.example',
      smtpHost: 'smtp.billjack.example',
      smtpPort: 465,
      smtpSecurity: 'tls',
      smtpUsername: 'post@billjack.example',
      smtpSecretEnc: smtp.ciphertext,
      smtpKeyVersion: smtp.keyVersion,
      imapHost: 'imap.billjack.example',
      imapPort: 993,
      imapSecurity: 'tls',
      imapUsername: 'post@billjack.example',
      imapSecretEnc: imap.ciphertext,
      imapKeyVersion: imap.keyVersion,
      sentFolder: 'Sent',
    });
    await ctx.db.insert(schema.aiSettings).values({
      id: ids.settingsId,
      workspaceId,
      model: DEFAULT_AI_MODEL,
      apiKeyEnc: ai.ciphertext,
      apiKeyKeyVersion: ai.keyVersion,
      apiKeyLast4: 'abcd',
      monthlyCallLimit: 200,
    });
    await ctx.db.insert(schema.webhooks).values([
      {
        id: ids.webhookId,
        workspaceId,
        url: 'https://hooks.billjack.example/eingang',
        events: ['invoice.finalized'],
        secretEnc: hook.ciphertext,
        secretKeyVersion: hook.keyVersion,
        createdBy: t.users.owner.id,
      },
      {
        id: ids.deletedWebhookId,
        workspaceId,
        url: 'https://hooks.billjack.example/alt',
        events: ['invoice.finalized'],
        secretEnc: gone.ciphertext,
        secretKeyVersion: gone.keyVersion,
        createdBy: t.users.owner.id,
      },
    ]);
    await ctx.db
      .update(schema.webhooks)
      .set({ deletedAt: t.clock.now() })
      .where(eq(schema.webhooks.id, ids.deletedWebhookId));
  });
  return { workspaceId, ...ids };
}

/** What the database holds now, opened with `runtime`'s keyring (throws when unreadable). */
async function readBack(runtime: KernelRuntime, stored: Stored) {
  const ws = { id: stored.workspaceId, name: 'Test' };
  return t.inWorkspace(ws, async (ctx) => {
    const [account] = await ctx.db
      .select()
      .from(schema.mailAccounts)
      .where(eq(schema.mailAccounts.id, stored.accountId));
    const [settings] = await ctx.db
      .select()
      .from(schema.aiSettings)
      .where(eq(schema.aiSettings.id, stored.settingsId));
    const [hook] = await ctx.db
      .select()
      .from(schema.webhooks)
      .where(eq(schema.webhooks.id, stored.webhookId));
    if (!account || !settings || !hook) throw new Error('rows missing');
    const open = (purpose: string, ciphertext: string | null, keyVersion: number | null) =>
      runtime.keyring.open(stored.workspaceId, purpose, {
        ciphertext: ciphertext ?? '',
        keyVersion: keyVersion ?? 0,
      });
    return {
      versions: [
        account.smtpKeyVersion,
        account.imapKeyVersion,
        settings.apiKeyKeyVersion,
        hook.secretKeyVersion,
      ],
      values: {
        smtp: open(SMTP_PURPOSE, account.smtpSecretEnc, account.smtpKeyVersion),
        imap: open(IMAP_PURPOSE, account.imapSecretEnc, account.imapKeyVersion),
        ai: open(KEY_PURPOSE, settings.apiKeyEnc, settings.apiKeyKeyVersion),
        webhook: open(WEBHOOK_SECRET_PURPOSE, hook.secretEnc, hook.secretKeyVersion),
      },
      updatedAt: account.updatedAt.toISOString(),
    };
  });
}

let a: Stored;
let b: Stored;
let locked: Stored;

beforeAll(async () => {
  t = await startTestbed();
  v1 = t.runtime;
  both = withKeys([
    [1, TEST_SECRET_KEY],
    [2, KEY_V2],
  ]);
  v2 = withKeys([[2, KEY_V2]]);
  a = await storeSecrets(t.workspaces.a.id);
  b = await storeSecrets(t.workspaces.b.id);
  // A locked workspace keeps its secrets, too – they are re-sealed as well.
  locked = await storeSecrets(t.workspaces.locked.id);
});

afterAll(async () => {
  await t.close();
});

describe('reseal after a key change', () => {
  it('reads old secrets with both keys set; the new version seals', async () => {
    expect(both.keyring.currentVersion).toBe(2);
    const read = await readBack(both, a);
    expect(read.versions).toEqual([1, 1, 1, 1]);
    expect(read.values).toEqual(PLAIN);
    expect(both.keyring.seal(a.workspaceId, SMTP_PURPOSE, 'x').keyVersion).toBe(2);
    // Without version 1 the old secrets are unreadable – the reason a re-seal is needed.
    await expect(readBack(v2, a)).rejects.toBeInstanceOf(SecretUnreadableError);
  });

  it('--check counts and writes nothing', async () => {
    const before = await readBack(both, a);
    const summary = await resealAll(both, sealedSecretHolders(), { check: true });
    expect(summary.total).toEqual({ checked: 12, resealed: 12, unreadable: 0 });
    expect(summary.workspaces).toBe(3);
    expect((await readBack(both, a)).versions).toEqual([1, 1, 1, 1]);
    expect((await readBack(both, a)).updatedAt).toBe(before.updatedAt);
  });

  it('re-seals every secret of every workspace with version 2; the values stay the same', async () => {
    const summary = await resealAll(both, sealedSecretHolders(), { check: false });
    expect(summary.total).toEqual({ checked: 12, resealed: 12, unreadable: 0 });
    expect(summary.holders.get('delivery.smtp_password')).toEqual({
      checked: 3,
      resealed: 3,
      unreadable: 0,
    });
    for (const stored of [a, b, locked]) {
      const read = await readBack(both, stored);
      expect(read.versions).toEqual([2, 2, 2, 2]);
      expect(read.values).toEqual(PLAIN);
    }
    // The summary and the log carry counts only.
    const printed = [...formatResealSummary(summary), ...t.logLines].join('\n');
    for (const value of Object.values(PLAIN)) expect(printed).not.toContain(value);
  });

  it('a second run changes nothing', async () => {
    const before = await t.inWorkspace(t.workspaces.a, (ctx) =>
      ctx.db.select().from(schema.mailAccounts),
    );
    const summary = await resealAll(both, sealedSecretHolders(), { check: false });
    expect(summary.total).toEqual({ checked: 12, resealed: 0, unreadable: 0 });
    const after = await t.inWorkspace(t.workspaces.a, (ctx) =>
      ctx.db.select().from(schema.mailAccounts),
    );
    expect(after).toEqual(before);
  });

  it('everything stays readable once version 1 is removed', async () => {
    for (const stored of [a, b, locked]) {
      expect((await readBack(v2, stored)).values).toEqual(PLAIN);
    }
    const summary = await resealAll(v2, sealedSecretHolders(), { check: true });
    expect(summary.total).toEqual({ checked: 12, resealed: 0, unreadable: 0 });
  });

  it('a damaged secret is counted, not swallowed, and does not hold up the rest', async () => {
    // B's SMTP password is damaged; B's AI key is sealed again with the old version 1.
    await t.inWorkspace(t.workspaces.b, (ctx) =>
      ctx.db
        .update(schema.mailAccounts)
        .set({ smtpSecretEnc: 'bj1.zerstoert.zerstoert' })
        .where(eq(schema.mailAccounts.id, b.accountId)),
    );
    await t.inWorkspace(t.workspaces.b, (ctx) =>
      ctx.db
        .update(schema.aiSettings)
        .set(
          (() => {
            const sealed = v1.keyring.seal(b.workspaceId, KEY_PURPOSE, PLAIN.ai);
            return { apiKeyEnc: sealed.ciphertext, apiKeyKeyVersion: sealed.keyVersion };
          })(),
        )
        .where(eq(schema.aiSettings.id, b.settingsId)),
    );
    const summary = await resealAll(both, sealedSecretHolders(), { check: false });
    expect(summary.total).toEqual({ checked: 12, resealed: 1, unreadable: 1 });
    expect(summary.holders.get('delivery.smtp_password')?.unreadable).toBe(1);
    expect(summary.holders.get('ai.api_key')?.resealed).toBe(1);
    const [settings] = await t.inWorkspace(t.workspaces.b, (ctx) =>
      ctx.db.select().from(schema.aiSettings).where(eq(schema.aiSettings.id, b.settingsId)),
    );
    expect(settings?.apiKeyKeyVersion).toBe(2);
    expect(formatResealSummary(summary).at(-1)).toContain('1 nicht lesbar');
  });
});
