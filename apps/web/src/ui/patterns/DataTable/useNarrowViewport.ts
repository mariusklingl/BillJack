import { useSyncExternalStore } from 'react';

// `size-breakpoint-narrow` (768 px): below it the shell is the phone layout and lists use the
// stacked list form. CSS handles the layout where it can (`max-narrow:`); this hook is for the
// places that must render something else (table → stacked list).
const QUERY = '(max-width: 767.98px)';

function subscribe(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const media = window.matchMedia(QUERY);
  media.addEventListener('change', onChange);
  return () => {
    media.removeEventListener('change', onChange);
  };
}

function getSnapshot(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(QUERY).matches;
}

/** `true` below 768 px. Always `false` where `matchMedia` does not exist (tests, server). */
export function useNarrowViewport(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
