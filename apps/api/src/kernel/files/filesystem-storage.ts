// StorageAdapter driver "file system" (docs/security.md §6): the bytes of a file live under
// FILE_STORAGE_DIR at a random key – never at a name derived from the upload. Writes are atomic
// (temporary file, fsync, hard link) and never overwrite an existing object.
import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { link, mkdir, open, readFile, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import type { StorageAdapter } from '../contract.ts';

/** `ab/cd/<32 hex>` – the only shape of key this driver accepts. */
const KEY = /^[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{32}$/;

/** A new random storage key; the first two bytes spread the files over sub-folders. */
export function newStorageKey(): string {
  const hex = randomBytes(16).toString('hex');
  return `${hex.slice(0, 2)}/${hex.slice(2, 4)}/${hex}`;
}

export class InvalidStorageKeyError extends Error {
  constructor() {
    super('Invalid storage key');
    this.name = 'InvalidStorageKeyError';
  }
}

export function createFilesystemStorage(rootDirectory: string): StorageAdapter {
  const root = path.resolve(rootDirectory);

  /** Maps a key to its path; anything that could leave the root is refused before any I/O. */
  const locate = (key: string): string => {
    if (!KEY.test(key)) throw new InvalidStorageKeyError();
    const target = path.resolve(root, ...key.split('/'));
    if (!target.startsWith(root + path.sep)) throw new InvalidStorageKeyError();
    return target;
  };

  return {
    put: async (key, bytes) => {
      const target = locate(key);
      const directory = path.dirname(target);
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const temporary = path.join(directory, `.tmp-${randomBytes(8).toString('hex')}`);
      const handle = await open(
        temporary,
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
        0o600,
      );
      try {
        await handle.writeFile(bytes);
        await handle.sync();
      } finally {
        await handle.close();
      }
      try {
        // link() fails if the target exists: a stored object is never replaced.
        await link(temporary, target);
      } finally {
        await unlink(temporary);
      }
    },

    get: async (key) => new Uint8Array(await readFile(locate(key))),

    exists: async (key) => {
      try {
        return (await stat(locate(key))).isFile();
      } catch (error) {
        if (error instanceof InvalidStorageKeyError) throw error;
        return false;
      }
    },
  };
}
