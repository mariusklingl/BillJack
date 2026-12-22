import { describe, expect, it } from 'vitest';
import {
  mailAddressSchema,
  mailDisplayNameSchema,
  mailHostSchema,
  saveMailAccountRequestSchema,
  sendDocumentRequestSchema,
} from './mail.ts';

const entity = { type: 'invoice', id: '01900000-0000-7000-8000-000000000001' } as const;

describe('mail contract', () => {
  it('accepts host names and IP literals, stores [::1] without brackets', () => {
    expect(mailHostSchema.parse(' SMTP.Billjack.Example ')).toBe('smtp.billjack.example');
    expect(mailHostSchema.parse('[::1]')).toBe('::1');
    expect(mailHostSchema.parse('10.0.0.5')).toBe('10.0.0.5');
    for (const bad of ['smtp.billjack.example:587', 'smtp billjack', 'a\r\nb', '-x.example', '']) {
      expect(mailHostSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('refuses addresses and names that could carry a header', () => {
    expect(mailAddressSchema.safeParse('kunde@billjack.example\r\nBcc: x@y.example').success).toBe(
      false,
    );
    expect(mailAddressSchema.safeParse('Kunde <kunde@billjack.example>').success).toBe(false);
    expect(mailAddressSchema.parse(' Kunde@Billjack.Example ')).toBe('kunde@billjack.example');
    expect(mailDisplayNameSchema.safeParse('Jana\nBcc: x@y.example').success).toBe(false);
  });

  it('allows ten recipients in all, each address once', () => {
    const ten = Array.from({ length: 10 }, (_, index) => `k${String(index)}@billjack.example`);
    const base = { entity, subject: 'Rechnung RE-1001', body: 'Hallo' };
    expect(sendDocumentRequestSchema.safeParse({ ...base, to: ten }).success).toBe(true);
    expect(
      sendDocumentRequestSchema.safeParse({
        ...base,
        to: ten.slice(0, 6),
        cc: ten.slice(6),
        bcc: ['x@billjack.example'],
      }).success,
    ).toBe(false);
    expect(
      sendDocumentRequestSchema.safeParse({ ...base, to: [ten[0]], cc: [ten[0]] }).success,
    ).toBe(false);
    expect(sendDocumentRequestSchema.safeParse({ ...base, to: [] }).success).toBe(false);
  });

  it('neutralizes a line break in the subject', () => {
    const parsed = sendDocumentRequestSchema.parse({
      entity,
      to: ['kunde@billjack.example'],
      subject: 'Rechnung RE-1001\r\nBcc: fremd@billjack.example',
      body: 'Hallo',
    });
    expect(parsed.subject).toBe('Rechnung RE-1001 Bcc: fremd@billjack.example');
  });

  it('takes a null password as "keep the stored one"', () => {
    const parsed = saveMailAccountRequestSchema.parse({
      fromName: 'Nordlicht Webstudio',
      fromEmail: 'hallo@billjack.example',
      smtp: {
        host: 'smtp.billjack.example',
        port: 587,
        security: 'starttls',
        username: 'hallo@billjack.example',
        password: null,
      },
      imap: null,
      bccSelf: true,
    });
    expect(parsed.smtp.password).toBeNull();
  });
});
