import { randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { decodeMasterKey, SecretKeyring, SecretUnreadableError } from './keyring.ts';

const WS_A = '0190f1b2-3c4d-7e5f-8a9b-0c1d2e3f4a00';
const WS_B = '0190f1b2-3c4d-7e5f-8a9b-0c1d2e3f4a01';
const PLAINTEXT = 'smtp-passwort-erfunden-123';

const keyV1 = randomBytes(32);
const keyV2 = randomBytes(32);

describe('SecretKeyring (AES-256-GCM envelope)', () => {
  it('seals and opens a secret', () => {
    const keyring = new SecretKeyring(new Map([[1, keyV1]]));
    const sealed = keyring.seal(WS_A, 'mail_account.smtp', PLAINTEXT);
    expect(sealed.keyVersion).toBe(1);
    expect(sealed.ciphertext).not.toContain(PLAINTEXT);
    expect(keyring.open(WS_A, 'mail_account.smtp', sealed)).toBe(PLAINTEXT);
  });

  it('uses a fresh data key and IV every time', () => {
    const keyring = new SecretKeyring(new Map([[1, keyV1]]));
    const one = keyring.seal(WS_A, 'mail_account.smtp', PLAINTEXT);
    const two = keyring.seal(WS_A, 'mail_account.smtp', PLAINTEXT);
    expect(one.ciphertext).not.toBe(two.ciphertext);
  });

  it('fails for another workspace, another purpose and altered ciphertext', () => {
    const keyring = new SecretKeyring(new Map([[1, keyV1]]));
    const sealed = keyring.seal(WS_A, 'mail_account.smtp', PLAINTEXT);
    expect(() => keyring.open(WS_B, 'mail_account.smtp', sealed)).toThrow(SecretUnreadableError);
    expect(() => keyring.open(WS_A, 'mail_account.imap', sealed)).toThrow(SecretUnreadableError);

    const parts = sealed.ciphertext.split('.');
    const data = Buffer.from(parts[2] ?? '', 'base64url');
    data[data.length - 20] = (data[data.length - 20] ?? 0) ^ 0x01;
    const altered = {
      ...sealed,
      ciphertext: [parts[0], parts[1], data.toString('base64url')].join('.'),
    };
    expect(() => keyring.open(WS_A, 'mail_account.smtp', altered)).toThrow(SecretUnreadableError);
    expect(() =>
      keyring.open(WS_A, 'mail_account.smtp', { ...sealed, ciphertext: 'bj1.x.y' }),
    ).toThrow(SecretUnreadableError);
    // The key version is authenticated too.
    expect(() => keyring.open(WS_A, 'mail_account.smtp', { ...sealed, keyVersion: 2 })).toThrow(
      SecretUnreadableError,
    );
  });

  it('reads old secrets after rotation V1 → V2 and seals new ones with V2', () => {
    const old = new SecretKeyring(new Map([[1, keyV1]])).seal(WS_A, 'bank.token', PLAINTEXT);
    const rotated = new SecretKeyring(
      new Map([
        [1, keyV1],
        [2, keyV2],
      ]),
    );
    expect(rotated.open(WS_A, 'bank.token', old)).toBe(PLAINTEXT);
    const fresh = rotated.seal(WS_A, 'bank.token', PLAINTEXT);
    expect(fresh.keyVersion).toBe(2);
    expect(new SecretKeyring(new Map([[2, keyV2]])).open(WS_A, 'bank.token', fresh)).toBe(
      PLAINTEXT,
    );
    expect(() => new SecretKeyring(new Map([[2, keyV2]])).open(WS_A, 'bank.token', old)).toThrow(
      SecretUnreadableError,
    );
  });

  it('never shows key material in errors, JSON or inspection', () => {
    const keyring = new SecretKeyring(new Map([[1, keyV1]]));
    const base64 = keyV1.toString('base64');
    const hex = keyV1.toString('hex');
    for (const text of [
      JSON.stringify(keyring),
      inspect(keyring, { depth: 10, showHidden: true }),
    ]) {
      expect(text).not.toContain(base64);
      expect(text).not.toContain(hex);
    }
    try {
      keyring.open(WS_B, 'x.y', keyring.seal(WS_A, 'x.y', PLAINTEXT));
    } catch (error) {
      expect(inspect(error)).not.toContain(base64);
      expect(inspect(error)).not.toContain(PLAINTEXT);
    }
  });

  it('accepts only 32-byte master keys', () => {
    expect(decodeMasterKey(keyV1.toString('base64'))).toHaveLength(32);
    expect(() => decodeMasterKey(randomBytes(16).toString('base64'))).toThrow();
    expect(() => decodeMasterKey('kein base64!')).toThrow();
  });
});
