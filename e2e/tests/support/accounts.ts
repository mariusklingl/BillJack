// What the first-start story hands over to the later files: the secrets of the test instance and
// the signed-in browser states of the three roles. Everything lives in e2e/.cache/run/ (not
// versioned; the next full run replaces it – outside test-results/, which Playwright empties at
// every start, so single files can be re-run against a stack that is still up) and only on this
// machine's disk.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const results = resolve(dirname(fileURLToPath(import.meta.url)), '../../.cache/run');

export type StackSecrets = {
  ownerPassword: string;
  ownerSecret: string;
  /** Recovery codes the first-start story did not use. */
  ownerRecoveryCodes: string[];
};

const secretsFile = resolve(results, 'stack-secrets.json');

export function writeStackSecrets(secrets: StackSecrets): void {
  mkdirSync(results, { recursive: true });
  writeFileSync(secretsFile, JSON.stringify(secrets), { mode: 0o600 });
}

export function readStackSecrets(): StackSecrets {
  return JSON.parse(readFileSync(secretsFile, 'utf8')) as StackSecrets;
}

export type Role = 'owner' | 'member' | 'readonly';

/** Where the browser state (cookies) of a role is stored. */
export function storageStatePath(role: Role): string {
  return resolve(results, 'auth', `${role}.json`);
}

/** Invented people of the three roles. */
export const PEOPLE = {
  member: {
    name: 'Kai Lorenz',
    email: 'kai@nordlicht-webstudio.example',
    password: 'erfundenes Mitarbeits-Passwort 5',
    role: 'member',
  },
  readonly: {
    name: 'Mara Voss',
    email: 'mara@nordlicht-webstudio.example',
    password: 'erfundenes Lese-Passwort 6',
    role: 'readonly',
  },
} as const;
