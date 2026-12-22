import 'react';

// Data-driven values go through CSS custom properties (`style={{ '--skeleton-width': '60%' }}`);
// the lint rule billjack-ui/no-inline-style allows exactly that and nothing else in `style`.
declare module 'react' {
  interface CSSProperties {
    [key: `--${string}`]: string | number | undefined;
  }
}
