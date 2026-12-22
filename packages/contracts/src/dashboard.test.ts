import { describe, expect, it } from 'vitest';
import { workItemHrefSchema, workItemSchema } from './dashboard.ts';

describe('workItemHrefSchema', () => {
  it('accepts relative paths of the web app, with a query', () => {
    for (const href of [
      '/',
      '/invoices?tab=overdue',
      '/invoices/01939c4e-0000-7000-8000-000000000b01',
    ]) {
      expect(workItemHrefSchema.safeParse(href).success, href).toBe(true);
    }
  });

  it('rejects everything that leaves the app', () => {
    for (const href of [
      'https://evil.example/',
      '//evil.example/x',
      '/\\evil.example',
      'javascript:alert(1)',
      'invoices',
      '/a b',
      '',
    ]) {
      expect(workItemHrefSchema.safeParse(href).success, href).toBe(false);
    }
  });
});

describe('workItemSchema', () => {
  it('needs a stable key, a kind, a severity, a title and a target', () => {
    const item = {
      key: 'invoice_overdue:1',
      kind: 'invoice_overdue',
      severity: 'urgent',
      title: 'Rechnung ist überfällig',
      href: '/invoices',
    };
    expect(workItemSchema.safeParse(item).success).toBe(true);
    expect(workItemSchema.safeParse({ ...item, severity: 'loud' }).success).toBe(false);
    expect(workItemSchema.safeParse({ ...item, count: 0 }).success).toBe(false);
  });
});
