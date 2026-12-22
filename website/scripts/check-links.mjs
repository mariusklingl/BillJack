// Checks every internal link and asset reference in the built site.
// VitePress only checks links in Markdown; links rendered by Vue components
// (landing page, feature cards, footer) are covered here.
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { BASE as base } from '../.vitepress/site.ts';

const dist = new URL('../.vitepress/dist/', import.meta.url).pathname;

function htmlFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return htmlFiles(path);
    return name.endsWith('.html') ? [path] : [];
  });
}

function resolves(pathname) {
  const rel = decodeURIComponent(pathname.slice(base.length));
  const candidates = [rel, `${rel}.html`, join(rel, 'index.html')];
  return candidates.some((c) => existsSync(join(dist, c)) && statSync(join(dist, c)).isFile());
}

const anchorsByFile = new Map();
function anchorsOf(file) {
  if (!anchorsByFile.has(file)) {
    const html = readFileSync(file, 'utf8');
    anchorsByFile.set(file, new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])));
  }
  return anchorsByFile.get(file);
}

function targetFile(pathname) {
  const rel = decodeURIComponent(pathname.slice(base.length));
  for (const c of [rel, `${rel}.html`, join(rel, 'index.html')]) {
    const p = join(dist, c);
    if (existsSync(p) && statSync(p).isFile() && p.endsWith('.html')) return p;
  }
  return undefined;
}

const problems = [];
for (const file of htmlFiles(dist)) {
  const html = readFileSync(file, 'utf8');
  for (const [, attr, value] of html.matchAll(/\s(href|src)="([^"]*)"/g)) {
    if (!value.startsWith('/')) continue; // external, relative or fragment-only links
    if (value.startsWith('//')) {
      problems.push(`${relative(dist, file)}: protocol-relative ${attr} ${value}`);
      continue;
    }
    const [pathAndQuery, hash] = value.split('#');
    const pathname = pathAndQuery.split('?')[0];
    if (!pathname.startsWith(base)) {
      problems.push(`${relative(dist, file)}: ${attr} without base path: ${value}`);
      continue;
    }
    if (!resolves(pathname)) {
      problems.push(`${relative(dist, file)}: dead ${attr}: ${value}`);
      continue;
    }
    const target = targetFile(pathname);
    if (hash && target && !anchorsOf(target).has(decodeURIComponent(hash))) {
      problems.push(`${relative(dist, file)}: missing anchor: ${value}`);
    }
  }
}

if (problems.length > 0) {
  console.error(`Link check failed (${problems.length}):\n${problems.join('\n')}`);
  process.exit(1);
}
console.log('Link check passed.');
