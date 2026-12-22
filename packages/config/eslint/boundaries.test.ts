// Proof for the acceptance criterion of the tooling:
// "an intentional import across a module boundary makes the lint fail".
// The fixture tree mirrors the repository layout; the config under test is the real one.
import path from 'node:path';
import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';
import { boundariesConfig } from './boundaries.js';

const root = path.join(import.meta.dirname, '__fixtures__', 'boundaries');

const eslint = new ESLint({
  cwd: root,
  overrideConfigFile: true,
  overrideConfig: [
    { files: ['**/*.ts'], languageOptions: { parser: tseslint.parser } },
    ...boundariesConfig({ rootPath: root, files: ['**/*.ts'] }),
  ],
});

async function boundaryErrors(relativeFile: string): Promise<string[]> {
  const [result] = await eslint.lintFiles([path.join(root, relativeFile)]);
  if (!result) throw new Error(`no lint result for ${relativeFile}`);
  // Any other problem (e.g. a config warning) would hide a broken setup: fail loudly.
  const unexpected = result.messages.filter(
    (m) => m.ruleId !== 'boundaries/dependencies' && m.ruleId !== 'no-restricted-imports',
  );
  expect(unexpected).toEqual([]);
  return result.messages.map((m) => m.message);
}

describe('module boundaries (eslint-plugin-boundaries)', () => {
  it('allows a backend module to import another module through public.ts', async () => {
    expect(await boundaryErrors('apps/api/src/modules/contacts/via-public.ts')).toEqual([]);
  });

  it('rejects a backend module importing another module’s internals', async () => {
    const errors = await boundaryErrors('apps/api/src/modules/contacts/via-internal.ts');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('public.ts');
  });

  it('allows imports inside the same module', async () => {
    expect(await boundaryErrors('apps/api/src/modules/contacts/same-module.ts')).toEqual([]);
  });

  it('rejects the kernel importing a module', async () => {
    expect(await boundaryErrors('apps/api/src/kernel/imports-module.ts')).toHaveLength(1);
  });

  it('allows packages/domain to use packages/contracts', async () => {
    expect(await boundaryErrors('packages/domain/src/uses-contracts.ts')).toEqual([]);
  });

  it('rejects packages/domain importing from apps/', async () => {
    expect(await boundaryErrors('packages/domain/src/uses-app.ts')).toHaveLength(1);
  });

  it('rejects packages/domain importing packages/db', async () => {
    expect(await boundaryErrors('packages/domain/src/uses-db.ts')).toHaveLength(1);
  });

  it('rejects packages/domain importing @billjack/db by package name', async () => {
    const errors = await boundaryErrors('packages/domain/src/uses-db-package.ts');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('@billjack/db');
  });

  it('rejects apps/web importing @billjack/db by package name', async () => {
    expect(await boundaryErrors('apps/web/src/modules/contacts/uses-db-package.ts')).toHaveLength(
      1,
    );
  });

  it('allows a web module to use the UI library through its index', async () => {
    expect(await boundaryErrors('apps/web/src/modules/contacts/ui-index.ts')).toEqual([]);
  });

  it('rejects a web module importing a UI primitive directly', async () => {
    expect(await boundaryErrors('apps/web/src/modules/contacts/ui-deep.ts')).toHaveLength(1);
  });
});
