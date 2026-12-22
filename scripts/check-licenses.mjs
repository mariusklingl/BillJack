// Fails if any installed dependency (direct or transitive) has a license outside the
// permissive allow list (docs/security.md §9, open-source readiness).
// Usage: pnpm licenses:check
import { execFileSync } from 'node:child_process';

const ALLOWED = new Set([
  'MIT',
  'MIT-0',
  'ISC',
  '0BSD',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'Unlicense',
  'CC0-1.0',
]);

// Packages allowed despite their license, each with the reason. Keep this list short.
const EXCEPTIONS = {
  // MPL-2.0 is file-level copyleft. Used only at build time by Vite/Tailwind (CSS
  // processing); not shipped in the app and not modified.
  lightningcss: 'build tool only',
  'lightningcss-darwin-arm64': 'platform binary of lightningcss',
  'lightningcss-darwin-x64': 'platform binary of lightningcss',
  'lightningcss-linux-x64-gnu': 'platform binary of lightningcss',
  'lightningcss-linux-x64-musl': 'platform binary of lightningcss',
  'lightningcss-linux-arm64-gnu': 'platform binary of lightningcss',
  'lightningcss-linux-arm64-musl': 'platform binary of lightningcss',
  // SIL OFL 1.1 is the license of the Source Sans 3 font files that ship with the app. It is
  // a font license (free to embed and redistribute, the files stay unmodified, the license
  // text ships in the package).
  '@fontsource-variable/source-sans-3': 'font files, SIL OFL 1.1',
  // The same font as static files: the PDF renderer cannot read variable fonts.
  '@fontsource/source-sans-3': 'font files, SIL OFL 1.1',
  // MPL-2.0 (file-level copyleft), used only by the accessibility tests, never shipped.
  '@axe-core/playwright': 'test tool only',
  'axe-core': 'test tool only',
  // CC-BY-4.0 browser-support data, pulled in by the lint plugin chain (browserslist);
  // lint time only, not shipped, not modified.
  'caniuse-lite': 'lint tooling data only',
};

const output = execFileSync('pnpm', ['-r', 'licenses', 'list', '--json'], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});
/** @type {Record<string, { name: string, versions: string[] }[]>} */
const byLicense = JSON.parse(output);

/**
 * True if the SPDX expression is allowed. `(A OR B)` is a choice for the user of the package,
 * so one allowed alternative is enough; `AND` and anything else must match exactly.
 */
function isAllowed(license) {
  const choice = /^\((.+)\)$/.exec(license)?.[1] ?? license;
  if (/\sAND\s|\sWITH\s/.test(choice)) return ALLOWED.has(license);
  return choice.split(/\s+OR\s+/).some((alternative) => ALLOWED.has(alternative.trim()));
}

const violations = [];
let count = 0;
for (const [license, packages] of Object.entries(byLicense)) {
  for (const pkg of packages) {
    count += 1;
    if (isAllowed(license) || pkg.name in EXCEPTIONS) continue;
    violations.push(`${pkg.name}@${pkg.versions.join(',')}: ${license}`);
  }
}

if (violations.length > 0) {
  console.error(`License check failed – not on the allow list:\n  ${violations.join('\n  ')}`);
  process.exit(1);
}
console.info(`License check passed: ${count} packages, all permissive or listed exceptions.`);
