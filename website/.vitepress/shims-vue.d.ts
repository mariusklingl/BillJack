// Module types for TypeScript: single-file components and side-effect style imports.
declare module '*.vue' {
  import type { Theme } from 'vitepress';

  const component: NonNullable<Theme['Layout']>;
  // eslint-disable-next-line no-restricted-syntax -- a .vue module has exactly one default export
  export default component;
}

declare module '*.css';
