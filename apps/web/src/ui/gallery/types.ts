import type { ComponentType } from 'react';

/** What a `*.gallery.tsx` file exports (as `gallery`) to appear at /dev/ui. */
export type GalleryEntry = {
  /** Name of the building block, e.g. "Button". The address is derived from it (`/dev/ui/button`). */
  readonly name: string;
  /** One line: what the page shows. */
  readonly summary?: string;
  /** Everything the building block can look like: variants and states, in the order of preview.html. */
  readonly Gallery: ComponentType;
};

export function defineGallery(entry: GalleryEntry): GalleryEntry {
  return entry;
}

export type GalleryLevel = 'primitives' | 'patterns' | 'layouts';

export type RegisteredGallery = GalleryEntry & {
  readonly level: GalleryLevel;
  readonly slug: string;
};
