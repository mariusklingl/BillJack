// One version for the whole project. The version of the root package.json is the source; every
// workspace package carries the same one, the API reports it, and a release tag must name it.
//
//   node scripts/version.mjs check            every package.json has the version of the root
//   node scripts/version.mjs check v1.2.3     … and the tag names exactly this version
//   node scripts/version.mjs set 1.2.3        writes the version into every package.json
//
// Needs nothing but Node.js (no installed dependencies), so it also runs first in a workflow.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/;

/** The package.json files of the workspace: the root and one level below apps/ and packages/. */
function manifests() {
  const paths = [join(root, 'package.json')];
  for (const group of ['apps', 'packages']) {
    for (const entry of readdirSync(join(root, group), { withFileTypes: true })) {
      if (entry.isDirectory()) paths.push(join(root, group, entry.name, 'package.json'));
    }
  }
  for (const single of ['e2e', 'website']) paths.push(join(root, single, 'package.json'));
  return paths;
}

const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const label = (path) => relative(root, path);

function fail(message) {
  console.error(`Version check failed: ${message}`);
  process.exit(1);
}

const [command, argument] = process.argv.slice(2);

if (command === 'set') {
  if (!VERSION.test(argument ?? '')) fail(`"${argument ?? ''}" is not a version like 1.2.3.`);
  for (const path of manifests()) {
    const text = readFileSync(path, 'utf8');
    // Replace the one line, so the formatting of the file stays as it is.
    const next = text.replace(/^(\s*"version":\s*")[^"]*(")/m, `$1${argument}$2`);
    if (next === text && read(path).version !== argument) fail(`${label(path)} has no version.`);
    writeFileSync(path, next);
  }
  console.log(`Version set to ${argument} in ${manifests().length} package.json files.`);
} else if (command === 'check') {
  const version = read(join(root, 'package.json')).version;
  if (!VERSION.test(version ?? '')) fail(`the root package.json has no valid version.`);
  const different = manifests().filter((path) => read(path).version !== version);
  if (different.length > 0) {
    fail(
      `these files do not carry version ${version}: ${different.map(label).join(', ')}. ` +
        `Run "node scripts/version.mjs set ${version}".`,
    );
  }
  if (argument !== undefined && argument !== `v${version}`) {
    fail(
      `the tag is ${argument}, but package.json says ${version}. Set the version first ` +
        `("node scripts/version.mjs set <version>"), commit, then tag that commit v<version>.`,
    );
  }
  console.log(`Version ${version} in ${manifests().length} package.json files.`);
} else {
  console.error('usage: version.mjs check [tag] | set <version>');
  process.exit(64);
}
