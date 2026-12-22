import type { GalleryEntry, GalleryLevel, RegisteredGallery } from './types.ts';

// Every building block brings its own `<Name>.gallery.tsx`. Nothing is registered by hand: a new
// block appears here by existing. The level comes from the folder (primitives, patterns, layouts).
const modules = import.meta.glob<{ gallery?: GalleryEntry }>(
  '../{primitives,patterns,layouts}/*/*.gallery.tsx',
  { eager: true },
);

const LEVELS: readonly GalleryLevel[] = ['primitives', 'patterns', 'layouts'];

export function toSlug(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .toLowerCase();
}

function levelOf(path: string): GalleryLevel {
  const level = LEVELS.find((candidate) => path.includes(`/${candidate}/`));
  if (!level) throw new Error(`Gallery outside of a known level: ${path}`);
  return level;
}

export const galleries: readonly RegisteredGallery[] = Object.entries(modules)
  .flatMap(([path, module]) =>
    module.gallery
      ? [{ ...module.gallery, level: levelOf(path), slug: toSlug(module.gallery.name) }]
      : [],
  )
  .sort(
    (a, b) =>
      LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.name.localeCompare(b.name, 'de'),
  );

export function findGallery(slug: string): RegisteredGallery | undefined {
  return galleries.find((entry) => entry.slug === slug);
}

export const LEVEL_TITLES: Readonly<Record<GalleryLevel, string>> = {
  primitives: 'Grundbausteine',
  patterns: 'Muster',
  layouts: 'Seitentypen',
};

export { LEVELS };
