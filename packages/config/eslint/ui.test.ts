// Proof for the acceptance criterion of the UI library: an intentional `bg-[#ff0000]`, a `p-11`,
// a `style={{ color: 'red' }}` and a native <button> in a module each make the lint fail.
// The fixture tree mirrors the repository layout; the config under test is the real one.
import path from 'node:path';
import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';
import { uiConfig } from './ui.js';
import { SPACING_SCALE, splitVariants } from './ui-rules.js';

const root = path.join(import.meta.dirname, '__fixtures__', 'ui');

const eslint = new ESLint({
  cwd: root,
  overrideConfigFile: true,
  overrideConfig: [
    {
      files: ['**/*.{ts,tsx}'],
      languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    },
    ...uiConfig(),
  ],
});

async function ruleIds(relativeFile: string): Promise<string[]> {
  const [result] = await eslint.lintFiles([path.join(root, 'apps/web/src', relativeFile)]);
  if (!result) throw new Error(`no lint result for ${relativeFile}`);
  const fatal = result.messages.filter((m) => m.fatal);
  expect(fatal).toEqual([]);
  return result.messages.flatMap((m) => (m.ruleId ? [m.ruleId] : []));
}

describe('UI library lint rules', () => {
  it('accepts code that sticks to the theme', async () => {
    expect(await ruleIds('modules/contacts/clean.tsx')).toEqual([]);
  });

  it('rejects an arbitrary colour (bg-[#ff0000])', async () => {
    expect(await ruleIds('modules/contacts/arbitrary-color.tsx')).toContain(
      'billjack-ui/no-arbitrary-values',
    );
  });

  it('rejects an arbitrary size (p-[13px])', async () => {
    expect(await ruleIds('modules/contacts/arbitrary-size.tsx')).toEqual([
      'billjack-ui/no-arbitrary-values',
    ]);
  });

  it('rejects a spacing step outside the scale (p-11)', async () => {
    expect(await ruleIds('modules/contacts/off-scale.tsx')).toEqual(['billjack-ui/spacing-scale']);
  });

  it('rejects off-scale steps in negative and size utilities', async () => {
    expect(await ruleIds('modules/contacts/off-scale-negative.tsx')).toEqual([
      'billjack-ui/spacing-scale',
      'billjack-ui/spacing-scale',
    ]);
  });

  it("rejects style={{ color: 'red' }}", async () => {
    expect(await ruleIds('modules/contacts/inline-style.tsx')).toEqual([
      'billjack-ui/no-inline-style',
    ]);
  });

  it('rejects a native <button> in a feature module', async () => {
    expect(await ruleIds('modules/contacts/native-button.tsx')).toEqual([
      'billjack-ui/no-native-controls',
    ]);
  });

  it('rejects <input>, <select>, <textarea>, <table> and <dialog> in a feature module', async () => {
    const ids = await ruleIds('modules/contacts/native-others.tsx');
    expect(ids.filter((id) => id === 'billjack-ui/no-native-controls')).toHaveLength(5);
  });

  it('allows native elements inside the library itself', async () => {
    expect(await ruleIds('ui/primitives/Thing/native-allowed.tsx')).toEqual([]);
  });

  it('applies the class rules to the library too', async () => {
    expect(await ruleIds('ui/primitives/Thing/arbitrary-in-ui.tsx')).toEqual([
      'billjack-ui/no-arbitrary-values',
    ]);
  });

  it('rejects !important in both Tailwind notations', async () => {
    expect(await ruleIds('modules/contacts/important.tsx')).toEqual([
      'billjack-ui/no-important',
      'billjack-ui/no-important',
    ]);
  });

  it('rejects the dark: variant', async () => {
    expect(await ruleIds('modules/contacts/dark-variant.tsx')).toEqual([
      'billjack-ui/no-dark-variant',
    ]);
  });

  it("rejects Tailwind's default theme (bg-red-500, text-lg, rounded-lg, shadow-md)", async () => {
    const ids = await ruleIds('modules/contacts/foreign-theme.tsx');
    expect(ids).toEqual(Array.from({ length: 4 }, () => 'billjack-ui/no-foreign-theme'));
  });

  it('rejects text-text-… (the text colours are text-muted, text-hint, …)', async () => {
    expect(await ruleIds('modules/contacts/doubled-text.tsx')).toEqual([
      'billjack-ui/no-foreign-theme',
    ]);
  });

  it('rejects colour values written in any string', async () => {
    const ids = await ruleIds('modules/contacts/raw-color-string.tsx');
    expect(ids).toEqual(['billjack-ui/no-raw-colors', 'billjack-ui/no-raw-colors']);
  });

  it('checks the rules of hooks', async () => {
    expect(await ruleIds('modules/contacts/hooks.tsx')).toContain('react-hooks/rules-of-hooks');
  });

  it('checks accessibility (jsx-a11y)', async () => {
    expect(await ruleIds('modules/contacts/a11y.tsx')).toContain('jsx-a11y/alt-text');
  });
});

describe('helpers', () => {
  it('splits variants from the utility, bracket-aware', () => {
    expect(splitVariants('hover:data-[state=open]:bg-accent')).toEqual({
      variants: ['hover', 'data-[state=open]'],
      utility: 'bg-accent',
    });
    expect(splitVariants('[&>svg]:size-icon').utility).toBe('size-icon');
    expect(splitVariants('p-[calc(1px+2px)]').utility).toBe('p-[calc(1px+2px)]');
  });

  it('has the scale of the design', () => {
    expect([...SPACING_SCALE]).toHaveLength(18);
  });
});
