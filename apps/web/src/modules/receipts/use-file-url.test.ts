import { describe, expect, it } from 'vitest';
import { previewTypeOf } from './use-file-url.ts';

describe('previewTypeOf (security: what a preview may be)', () => {
  it('knows the types a receipt file may have', () => {
    expect(previewTypeOf('application/pdf')).toBe('application/pdf');
    expect(previewTypeOf('image/png')).toBe('image/png');
    expect(previewTypeOf('image/jpeg')).toBe('image/jpeg');
  });

  it('gives no preview type for anything a browser could run or lay out as a page', () => {
    for (const mime of ['text/html', 'image/svg+xml', 'application/xhtml+xml', 'text/xml', '']) {
      expect(previewTypeOf(mime)).toBeNull();
    }
  });
});
