// Module boundaries of BillJack (docs/architecture.md §3, §4).
//
// Every file of the repository belongs to one element type below. The policies say which
// element types may import which. Anything not listed is forbidden ("default: disallow").
//
// The most important policies:
//   • A backend module imports another backend module only through its `public.ts`.
//     The same holds for web modules.
//   • `packages/domain` is pure logic: it knows nothing from `apps/`, `packages/db` or
//     `packages/pdf` (only `packages/contracts`).
//   • `packages/contracts` depends on nothing inside the repository.
//   • The kernel never imports a module; modules are wired up by `app.ts` via their manifest.
//   • Web module code reaches the UI library only through `apps/web/src/ui/index.ts`.
import boundaries from 'eslint-plugin-boundaries';

/** @type {import('eslint-plugin-boundaries').Settings['boundaries/elements']} */
export const elements = [
  // apps/api
  {
    type: 'api-module',
    pattern: 'apps/api/src/modules/*',
    capture: ['module'],
    partialMatch: false,
  },
  { type: 'api-kernel', pattern: 'apps/api/src/kernel', partialMatch: false },
  { type: 'api-app', pattern: 'apps/api/src', partialMatch: false },
  // apps/web
  {
    type: 'web-module',
    pattern: 'apps/web/src/modules/*',
    capture: ['module'],
    partialMatch: false,
  },
  { type: 'web-ui', pattern: 'apps/web/src/ui', partialMatch: false },
  { type: 'web-shell', pattern: 'apps/web/src/app', partialMatch: false },
  { type: 'web-i18n', pattern: 'apps/web/src/i18n', partialMatch: false },
  { type: 'web-api', pattern: 'apps/web/src/api', partialMatch: false },
  { type: 'web-forms', pattern: 'apps/web/src/forms', partialMatch: false },
  { type: 'web-entry', pattern: 'apps/web/src', partialMatch: false },
  // packages
  { type: 'contracts', pattern: 'packages/contracts', partialMatch: false },
  { type: 'domain', pattern: 'packages/domain', partialMatch: false },
  { type: 'db', pattern: 'packages/db', partialMatch: false },
  { type: 'pdf', pattern: 'packages/pdf', partialMatch: false },
  { type: 'config', pattern: 'packages/config', partialMatch: false },
  // tests
  { type: 'e2e', pattern: 'e2e', partialMatch: false },
].map((descriptor) => ({ ...descriptor, stopMatching: true }));

const SHARED = ['contracts', 'domain'];

/** Short helper: allow importing any file of the given element types. */
const toTypes = (types) => ({ to: { element: { types } } });

/** @type {import('eslint-plugin-boundaries').DependenciesPolicy[]} */
export const policies = [
  // Files inside the same element may import each other freely.
  { allow: { dependency: { relationship: { to: 'internal' } } } },

  // ── packages ────────────────────────────────────────────────────────────────
  // contracts: depends on nothing inside the repository (only on zod).
  // domain: pure logic, may only use contracts.
  { from: { element: { type: 'domain' } }, allow: toTypes(['contracts']) },
  { from: { element: { type: 'db' } }, allow: toTypes(['contracts']) },
  { from: { element: { type: 'pdf' } }, allow: toTypes(SHARED) },

  // ── apps/api ────────────────────────────────────────────────────────────────
  {
    from: { element: { type: 'api-kernel' } },
    allow: toTypes([...SHARED, 'db']),
  },
  {
    from: { element: { type: 'api-module' } },
    allow: [
      toTypes([...SHARED, 'db', 'pdf', 'api-kernel']),
      // Another module: only its public surface.
      { to: { element: { type: 'api-module', fileInternalPath: 'public.ts' } } },
    ],
  },
  {
    // app.ts, main.ts, worker.ts, env.ts: compose kernel and modules.
    from: { element: { type: 'api-app' } },
    allow: [
      toTypes([...SHARED, 'db', 'pdf', 'api-kernel']),
      { to: { element: { type: 'api-module', fileInternalPath: ['module.ts', 'public.ts'] } } },
    ],
  },

  // ── apps/web ────────────────────────────────────────────────────────────────
  { from: { element: { type: 'web-ui' } }, allow: toTypes([...SHARED, 'web-i18n']) },
  // The API client and the form helpers: used by the shell and by modules through their index.ts.
  { from: { element: { type: 'web-api' } }, allow: toTypes(SHARED) },
  {
    from: { element: { type: 'web-forms' } },
    allow: [
      toTypes([...SHARED, 'web-i18n']),
      { to: { element: { types: ['web-ui', 'web-api'], fileInternalPath: 'index.ts' } } },
    ],
  },
  {
    from: { element: { type: 'web-module' } },
    allow: [
      toTypes([...SHARED, 'web-i18n']),
      {
        to: {
          element: { types: ['web-ui', 'web-api', 'web-forms'], fileInternalPath: 'index.ts' },
        },
      },
      { to: { element: { type: 'web-module', fileInternalPath: 'public.ts' } } },
    ],
  },
  {
    from: { element: { type: 'web-shell' } },
    allow: [
      toTypes([...SHARED, 'web-i18n']),
      {
        to: {
          element: { types: ['web-ui', 'web-api', 'web-forms'], fileInternalPath: 'index.ts' },
        },
      },
      // The fake API of the tests, and the development-only gallery (/dev/ui): the router loads
      // it lazily and the production build drops it (src/app/router.tsx).
      { to: { element: { type: 'web-api', fileInternalPath: 'testing.ts' } } },
      { to: { element: { type: 'web-ui', fileInternalPath: 'gallery/index.ts' } } },
      { to: { element: { type: 'web-module', fileInternalPath: ['module.ts', 'public.ts'] } } },
    ],
  },
  {
    from: { element: { type: 'web-entry' } },
    allow: [
      toTypes([...SHARED, 'web-shell', 'web-i18n']),
      { to: { element: { type: 'web-ui', fileInternalPath: ['index.ts', '*.css'] } } },
    ],
  },
  {
    // The typed API client (hono/client) needs the type of the API app – types only.
    from: { element: { types: ['web-module', 'web-shell', 'web-entry', 'web-api'] } },
    allow: {
      to: { element: { type: 'api-app', fileInternalPath: 'app.ts' } },
      dependency: { kind: 'type' },
    },
  },

  // ── explicit messages for the most common mistakes (last matching policy wins) ──
  {
    from: { element: { types: ['api-module', 'web-module'] } },
    disallow: {
      to: { element: { types: ['api-module', 'web-module'], fileInternalPath: '!public.ts' } },
    },
    message:
      'A module may import another module only through its public.ts (docs/architecture.md §4).',
  },
  {
    from: { element: { type: 'web-module' } },
    disallow: {
      to: { element: { type: 'web-ui', fileInternalPath: '!index.ts' } },
    },
    message:
      'Import UI building blocks only from apps/web/src/ui (index.ts) – docs/conventions.md §UI.',
  },
];

// Imports by package name (`@billjack/db`) are checked separately: the boundaries plugin
// treats a package that is not a declared dependency as external and would let it pass.
const ALL_PACKAGES = ['contracts', 'domain', 'db', 'pdf', 'config', 'api', 'web', 'e2e'];

/** Package-name imports each workspace part may use (everything else is forbidden). */
export const allowedPackageImports = {
  'packages/contracts': [],
  'packages/domain': ['contracts'],
  'packages/db': ['contracts'],
  'packages/pdf': ['contracts', 'domain'],
  'apps/api': ['contracts', 'domain', 'db', 'pdf'],
  'apps/web': ['contracts', 'domain'],
  e2e: [],
};

function restrictedPackageImportsConfigs() {
  return Object.entries(allowedPackageImports).map(([folder, allowed]) => ({
    files: [`${folder}/**/*.{ts,tsx}`],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: ALL_PACKAGES.filter((name) => !allowed.includes(name)).map((name) => ({
            group: [`@billjack/${name}`, `@billjack/${name}/**`],
            message: `${folder} must not depend on @billjack/${name} (packages/config/eslint/boundaries.js).`,
          })),
        },
      ],
    },
  }));
}

/**
 * ESLint flat-config blocks that enforce the module boundaries.
 * @param {{ rootPath: string, files?: string[] }} options
 * @returns {import('eslint').Linter.Config[]}
 */
export function boundariesConfig({ rootPath, files = ['**/*.{ts,tsx,js,mjs}'] }) {
  return [boundariesPluginConfig({ rootPath, files }), ...restrictedPackageImportsConfigs()];
}

function boundariesPluginConfig({ rootPath, files }) {
  return {
    files,
    plugins: { boundaries },
    settings: {
      'boundaries/root-path': rootPath,
      'boundaries/elements': elements,
      'boundaries/include': ['apps/**', 'packages/**', 'e2e/**'],
      'import/resolver': {
        node: { extensions: ['.ts', '.tsx', '.js', '.mjs', '.json'] },
      },
    },
    rules: {
      'boundaries/dependencies': [2, { default: 'disallow', policies }],
    },
  };
}
