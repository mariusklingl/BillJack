import { describe, expect, it } from 'vitest';
import { settingsSections } from '../settings/public.ts';
import { categoriesModule } from './module.ts';

describe('categories module', () => {
  it('has the page /settings/categories and an entry in the settings navigation', () => {
    expect(categoriesModule.routes.map((route) => route.path)).toEqual(['/settings/categories']);
    expect(settingsSections.find((section) => section.id === 'categories')?.href).toBe(
      '/settings/categories',
    );
  });
});
