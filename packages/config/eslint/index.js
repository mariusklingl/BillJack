// Shared ESLint flat config for the whole repository (docs/conventions.md).
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import { boundariesConfig } from './boundaries.js';
import { uiConfig } from './ui.js';

/**
 * @param {{ rootPath: string }} options  absolute path of the repository root
 * @returns {import('eslint').Linter.Config[]}
 */
export function createConfig({ rootPath }) {
  return [
    {
      ignores: [
        '**/node_modules/**',
        '**/dist/**',
        '**/coverage/**',
        '**/.turbo/**',
        'packages/db/migrations/**',
        'packages/config/eslint/__fixtures__/**',
        'e2e/test-results/**',
        'e2e/playwright-report/**',
        // Not part of the code base (planning, design work, real data).
        'plan/**',
        'memory/**',
        'design/**',
        'resources/**',
        'screenShots_sevDesk/**',
        '.claude/**',
      ],
    },
    js.configs.recommended,
    ...tseslint.configs.recommendedTypeChecked,
    {
      languageOptions: {
        parserOptions: {
          projectService: true,
          tsconfigRootDir: rootPath,
        },
      },
      linterOptions: { reportUnusedDisableDirectives: 'error' },
    },
    {
      files: ['**/*.{ts,tsx}'],
      rules: {
        // CONVENTIONS §TypeScript: no any, no ts-ignore, no casting errors away.
        '@typescript-eslint/no-explicit-any': 'error',
        '@typescript-eslint/ban-ts-comment': [
          'error',
          { 'ts-expect-error': 'allow-with-description' },
        ],
        '@typescript-eslint/consistent-type-imports': 'error',
        '@typescript-eslint/no-unused-vars': [
          'error',
          { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
        ],
        // Named exports only (CONVENTIONS); tool config files are exempted below.
        'no-restricted-syntax': [
          'error',
          {
            selector: 'ExportDefaultDeclaration',
            message: 'Use named exports (docs/conventions.md).',
          },
        ],
        eqeqeq: ['error', 'always'],
      },
    },
    {
      // Domain logic never reads the wall clock: "today" comes from ctx.clock (CONVENTIONS §Zeit).
      files: ['packages/domain/src/**/*.ts'],
      ignores: ['**/*.test.ts'],
      rules: {
        'no-restricted-syntax': [
          'error',
          {
            selector: 'ExportDefaultDeclaration',
            message: 'Use named exports (docs/conventions.md).',
          },
          {
            selector: "NewExpression[callee.name='Date'][arguments.length=0]",
            message: 'Domain logic must not read the clock. Pass the date in (ctx.clock).',
          },
          {
            selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
            message: 'Domain logic must not read the clock. Pass the date in (ctx.clock).',
          },
        ],
      },
    },
    {
      // Plain JS (config files): no type information available.
      files: ['**/*.{js,mjs,cjs}'],
      ...tseslint.configs.disableTypeChecked,
    },
    {
      // Node scripts and config files written in plain JS.
      files: ['**/*.{js,mjs,cjs}'],
      languageOptions: {
        globals: { process: 'readonly', console: 'readonly', URL: 'readonly' },
      },
    },
    {
      // Classic browser scripts served as they are (no bundler): browser globals, no TypeScript.
      files: ['apps/web/public/**/*.js'],
      languageOptions: {
        globals: { window: 'readonly', document: 'readonly', localStorage: 'readonly' },
      },
    },
    {
      // Tools that require a default export.
      files: [
        '**/vite.config.ts',
        '**/vitest.config.ts',
        '**/drizzle.config.ts',
        '**/playwright.config.ts',
        '**/playwright.visual.config.ts',
        '**/playwright.screenshots.config.ts',
        'eslint.config.js',
      ],
      rules: { 'no-restricted-syntax': 'off' },
    },
    ...uiConfig(),
    ...boundariesConfig({ rootPath }),
  ];
}
