import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { identitySettings, loadEnv, smtpSettings } from './env.ts';

const keyV1 = randomBytes(32).toString('base64');
const base = {
  NODE_ENV: 'development',
  PUBLIC_URL: 'https://billjack.example',
  DATABASE_URL: 'postgres://billjack_app:erfunden@127.0.0.1:54320/billjack',
  FILE_STORAGE_DIR: './storage/files',
  SECRETS_MASTER_KEY_V1: keyV1,
  AUTH_SECRET: randomBytes(32).toString('base64url'),
};

describe('loadEnv', () => {
  it('reads master keys by version and collects the values to mask', () => {
    const keyV2 = randomBytes(32).toString('base64');
    const env = loadEnv({ ...base, SECRETS_MASTER_KEY_V2: keyV2 });
    expect([...env.masterKeys.keys()].sort()).toEqual([1, 2]);
    expect(env.secretValues).toEqual(expect.arrayContaining(['erfunden', keyV1, keyV2]));
    expect(env.fileStorageRoot.startsWith('/')).toBe(true);
    expect(env.TRUST_PROXY_HOPS).toBe(0);
  });

  it('starts without version 1 once a newer key is set; the highest version seals', () => {
    const keyV2 = randomBytes(32).toString('base64');
    const env = loadEnv({
      ...base,
      SECRETS_MASTER_KEY_V1: undefined,
      SECRETS_MASTER_KEY_V2: keyV2,
    });
    expect([...env.masterKeys.keys()]).toEqual([2]);
    // An emptied variable (or emptied secret file) counts as removed, not as malformed.
    const emptied = loadEnv({ ...base, SECRETS_MASTER_KEY_V1: '', SECRETS_MASTER_KEY_V2: keyV2 });
    expect([...emptied.masterKeys.keys()]).toEqual([2]);
    expect(() => loadEnv({ ...base, SECRETS_MASTER_KEY_V1: '' })).toThrow(
      /SECRETS_MASTER_KEY_V1: required/,
    );
  });

  it('refuses a missing or malformed master key and never echoes values', () => {
    expect(() => loadEnv({ ...base, SECRETS_MASTER_KEY_V1: undefined })).toThrow(
      /SECRETS_MASTER_KEY_V1: required/,
    );
    const short = randomBytes(16).toString('base64');
    let message = '';
    try {
      loadEnv({ ...base, SECRETS_MASTER_KEY_V1: short });
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toContain('SECRETS_MASTER_KEY_V1');
    expect(message).not.toContain(short);
  });

  it('reads the AI address switch, never a provider key', () => {
    expect(loadEnv(base).aiPolicy).toEqual({ allowPrivateHosts: false });
    expect(loadEnv({ ...base, AI_ALLOW_PRIVATE_HOSTS: 'true' }).aiPolicy).toEqual({
      allowPrivateHosts: true,
    });
    expect(() => loadEnv({ ...base, AI_ALLOW_PRIVATE_HOSTS: 'ja' })).toThrow(
      /AI_ALLOW_PRIVATE_HOSTS/,
    );
    expect(loadEnv(base)).not.toHaveProperty('ANTHROPIC_API_KEY');
  });

  it('requires PUBLIC_URL', () => {
    expect(() => loadEnv({ ...base, PUBLIC_URL: undefined })).toThrow(/PUBLIC_URL/);
  });

  it('reads sign-in settings with safe defaults and masks the auth secrets', () => {
    const env = loadEnv({ ...base, SETUP_TOKEN: 'erfundenes-einrichtungs-token-1234' });
    const settings = identitySettings(env);
    expect(settings.sessionIdleMs).toBe(12 * 60 * 60 * 1000);
    expect(settings.sessionMaxAgeMs).toBe(14 * 24 * 60 * 60 * 1000);
    expect(settings.breachCheck).toBe(true);
    expect(settings.production).toBe(false);
    expect(env.secretValues).toEqual(
      expect.arrayContaining([base.AUTH_SECRET, 'erfundenes-einrichtungs-token-1234']),
    );
    // An empty SETUP_TOKEN keeps the setup closed.
    expect(identitySettings(loadEnv({ ...base, SETUP_TOKEN: '' })).setupToken).toBeUndefined();
  });

  it('requires a long AUTH_SECRET and a long SETUP_TOKEN', () => {
    expect(() => loadEnv({ ...base, AUTH_SECRET: 'kurz' })).toThrow(/AUTH_SECRET/);
    expect(() => loadEnv({ ...base, SETUP_TOKEN: 'kurz' })).toThrow(/SETUP_TOKEN/);
  });

  it('runs as production when NODE_ENV is missing or empty (safe by default)', () => {
    const { NODE_ENV: _mode, ...withoutMode } = base;
    const source: NodeJS.ProcessEnv = {
      ...withoutMode,
      MAIL_ALLOW_PRIVATE_HOSTS: 'true',
      AI_ALLOW_PRIVATE_HOSTS: 'true',
    };
    const env = loadEnv(source);
    expect(env.NODE_ENV).toBe('production');
    // Written back, so the policies that read process.env later see production as well.
    expect(source['NODE_ENV']).toBe('production');
    expect(identitySettings(env).production).toBe(true);
    expect(env.mailPolicy.allowPrivateHosts).toBe(false);
    expect(env.aiPolicy).toEqual({ allowPrivateHosts: false });

    expect(loadEnv({ ...withoutMode, NODE_ENV: '' }).NODE_ENV).toBe('production');
    // The production checks apply: no plain http, no published example secrets.
    expect(() => loadEnv({ ...withoutMode, PUBLIC_URL: 'http://billjack.example' })).toThrow(
      /PUBLIC_URL: must be https in production/,
    );
    expect(() =>
      loadEnv({ ...withoutMode, AUTH_SECRET: 'billjack-dev-only-auth-secret-not-for-production' }),
    ).toThrow(/AUTH_SECRET: the example value must be replaced/);
    // Development has to be asked for explicitly.
    expect(loadEnv({ ...withoutMode, NODE_ENV: 'development' }).NODE_ENV).toBe('development');
  });

  it('refuses the published example secrets and plain http in production', () => {
    const production = { ...base, NODE_ENV: 'production' };
    expect(loadEnv(production).NODE_ENV).toBe('production');

    // The values of `.env.example`: fine for development, refused in production.
    const exampleAuthSecret = 'billjack-dev-only-auth-secret-not-for-production';
    const exampleMasterKey = Buffer.from('billjack-dev-only-master-key-v1!').toString('base64');
    expect(
      loadEnv({ ...base, AUTH_SECRET: exampleAuthSecret, SECRETS_MASTER_KEY_V1: exampleMasterKey })
        .NODE_ENV,
    ).toBe('development');

    let message = '';
    try {
      loadEnv({
        ...production,
        PUBLIC_URL: 'http://billjack.example',
        AUTH_SECRET: exampleAuthSecret,
        SECRETS_MASTER_KEY_V1: exampleMasterKey,
      });
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toContain('PUBLIC_URL: must be https in production');
    expect(message).toContain('AUTH_SECRET: the example value must be replaced');
    expect(message).toContain('SECRETS_MASTER_KEY_V1: the example value must be replaced');
    expect(message).not.toContain(exampleAuthSecret);
    expect(message).not.toContain(exampleMasterKey);
  });

  it('enforces TLS for SMTP except towards a loopback mail catcher in development', () => {
    const dev = smtpSettings(
      loadEnv({
        ...base,
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: '1025',
        SMTP_FROM: 'BillJack <no-reply@billjack.example>',
      }),
    );
    expect(dev?.allowInsecure).toBe(true);
    const remote = smtpSettings(
      loadEnv({
        ...base,
        SMTP_HOST: 'mail.billjack.example',
        SMTP_FROM: 'no-reply@billjack.example',
      }),
    );
    expect(remote?.allowInsecure).toBe(false);
    const productionLoopback = smtpSettings(
      loadEnv({
        ...base,
        NODE_ENV: 'production',
        SMTP_HOST: '127.0.0.1',
        SMTP_FROM: 'no-reply@billjack.example',
      }),
    );
    expect(productionLoopback?.allowInsecure).toBe(false);
    expect(() => smtpSettings(loadEnv({ ...base, NODE_ENV: 'production' }))).toThrow(/SMTP_HOST/);
    expect(smtpSettings(loadEnv(base))).toBeUndefined();
  });
});
