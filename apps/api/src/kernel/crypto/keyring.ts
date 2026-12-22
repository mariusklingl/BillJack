// Envelope encryption for secrets at rest (docs/security.md §5): every secret gets its own
// random data key (AES-256-GCM); the data key is encrypted with the master key of the current
// version. Workspace and purpose are authenticated data – a ciphertext copied to another
// workspace or used for another purpose does not open. Only `node:crypto` is used.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
import type { SealedSecret } from '../contract.ts';

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const FORMAT = 'bj1';
const PURPOSE = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/;

/** Thrown for every failure to open a secret; never says why (no oracle, no key material). */
export class SecretUnreadableError extends Error {
  constructor() {
    super('Secret could not be opened');
    this.name = 'SecretUnreadableError';
  }
}

/** Decodes a master key from Base64; it must be exactly 32 bytes. */
export function decodeMasterKey(base64: string): Buffer {
  const trimmed = base64.trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed)) throw new Error('Master key is not Base64');
  const key = Buffer.from(trimmed, 'base64');
  if (key.length !== KEY_BYTES) throw new Error(`Master key must be ${KEY_BYTES} bytes`);
  return key;
}

function encrypt(key: Uint8Array, plaintext: Uint8Array, aad: Buffer): Buffer {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(aad);
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, body, cipher.getAuthTag()]);
}

function decrypt(key: Uint8Array, sealed: Buffer, aad: Buffer): Buffer {
  if (sealed.length < IV_BYTES + TAG_BYTES) throw new SecretUnreadableError();
  const iv = sealed.subarray(0, IV_BYTES);
  const tag = sealed.subarray(sealed.length - TAG_BYTES);
  const body = sealed.subarray(IV_BYTES, sealed.length - TAG_BYTES);
  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]);
}

function context(workspaceId: string, purpose: string, part: 'key' | 'data', version: number) {
  return Buffer.from([FORMAT, part, `v${version}`, workspaceId, purpose].join('\u0000'), 'utf8');
}

/**
 * Holds the master keys by version. The newest version encrypts; every version decrypts, so a
 * key change (`SECRETS_MASTER_KEY_V2`) keeps old secrets readable until they are re-sealed.
 */
export class SecretKeyring {
  readonly #keys: ReadonlyMap<number, Buffer>;
  readonly currentVersion: number;

  constructor(keys: ReadonlyMap<number, Uint8Array>) {
    if (keys.size === 0) throw new Error('At least one master key is required');
    const copies = new Map<number, Buffer>();
    for (const [version, key] of keys) {
      if (!Number.isSafeInteger(version) || version < 1) throw new Error('Invalid key version');
      if (key.length !== KEY_BYTES) throw new Error(`Master key must be ${KEY_BYTES} bytes`);
      copies.set(version, Buffer.from(key));
    }
    this.#keys = copies;
    this.currentVersion = Math.max(...copies.keys());
  }

  seal(workspaceId: string, purpose: string, plaintext: string): SealedSecret {
    assertPurpose(purpose);
    const version = this.currentVersion;
    const masterKey = this.#key(version);
    const dataKey = randomBytes(KEY_BYTES);
    try {
      const wrappedKey = encrypt(masterKey, dataKey, context(workspaceId, purpose, 'key', version));
      const data = encrypt(
        dataKey,
        Buffer.from(plaintext, 'utf8'),
        context(workspaceId, purpose, 'data', version),
      );
      return {
        ciphertext: [FORMAT, wrappedKey.toString('base64url'), data.toString('base64url')].join(
          '.',
        ),
        keyVersion: version,
      };
    } finally {
      dataKey.fill(0);
    }
  }

  open(workspaceId: string, purpose: string, sealed: SealedSecret): string {
    assertPurpose(purpose);
    const parts = sealed.ciphertext.split('.');
    const masterKey = this.#keys.get(sealed.keyVersion);
    if (parts.length !== 3 || parts[0] !== FORMAT || !masterKey) throw new SecretUnreadableError();
    let dataKey: Buffer | undefined;
    try {
      dataKey = decrypt(
        masterKey,
        Buffer.from(parts[1] ?? '', 'base64url'),
        context(workspaceId, purpose, 'key', sealed.keyVersion),
      );
      return decrypt(
        dataKey,
        Buffer.from(parts[2] ?? '', 'base64url'),
        context(workspaceId, purpose, 'data', sealed.keyVersion),
      ).toString('utf8');
    } catch {
      throw new SecretUnreadableError();
    } finally {
      dataKey?.fill(0);
    }
  }

  #key(version: number): Buffer {
    const key = this.#keys.get(version);
    if (!key) throw new Error(`No master key for version ${version}`);
    return key;
  }

  // Never print key material, whatever a caller logs or serialises by accident.
  toJSON(): string {
    return '[SecretKeyring]';
  }

  [inspect.custom](): string {
    return `SecretKeyring { versions: ${[...this.#keys.keys()].join(', ')} }`;
  }
}

function assertPurpose(purpose: string): void {
  if (!PURPOSE.test(purpose) || purpose.length > 100) {
    throw new Error('Invalid secret purpose: expected e.g. mail_account.smtp');
  }
}
