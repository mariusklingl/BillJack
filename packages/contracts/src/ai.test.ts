import { describe, expect, it } from 'vitest';
import {
  aiApiKeySchema,
  aiBaseUrlSchema,
  aiProposalSchema,
  receiptProposalSchema,
  saveAiSettingsRequestSchema,
  textProposalSchema,
} from './ai.ts';

const ID = '01939f6e-0000-7000-8000-000000000001';

const receipt = {
  kind: 'receipt',
  counterpartyName: 'Papierhaus Nord',
  contactId: null,
  number: 'R-2027-118',
  receiptDate: '2027-03-04',
  dueDate: null,
  serviceDate: null,
  grossCents: 4_760,
  original: null,
  categoryId: ID,
  items: [{ description: 'Druckerpapier', amountCents: 4_760, categoryId: ID }],
};

describe('aiBaseUrlSchema', () => {
  it('takes https addresses only, without credentials, query or fragment', () => {
    expect(aiBaseUrlSchema.safeParse('https://gateway.billjack.example/v1').success).toBe(true);
    for (const value of [
      'http://gateway.billjack.example',
      'https://user:secret@gateway.billjack.example',
      'https://gateway.billjack.example/?key=1',
      'https://gateway.billjack.example/#frag',
      'ftp://gateway.billjack.example',
    ]) {
      expect(aiBaseUrlSchema.safeParse(value).success, value).toBe(false);
    }
  });
});

describe('aiApiKeySchema', () => {
  it('refuses spaces, line breaks and short values', () => {
    expect(aiApiKeySchema.safeParse('sk-test-erfunden-0001').success).toBe(true);
    expect(aiApiKeySchema.safeParse('sk test erfunden').success).toBe(false);
    expect(aiApiKeySchema.safeParse('sk-test\r\nX-Evil: 1').success).toBe(false);
    expect(aiApiKeySchema.safeParse('short').success).toBe(false);
  });
});

describe('saveAiSettingsRequestSchema', () => {
  it('takes every capability once and defaults the agreement to no', () => {
    const parsed = saveAiSettingsRequestSchema.parse({
      model: 'claude-opus-5-5',
      baseUrl: null,
      enabledCapabilities: ['receipt_extraction'],
      monthlyCallLimit: 200,
    });
    expect(parsed.acceptDataTransfer).toBe(false);
    expect(
      saveAiSettingsRequestSchema.safeParse({
        ...parsed,
        enabledCapabilities: ['receipt_extraction', 'receipt_extraction'],
      }).success,
    ).toBe(false);
    expect(saveAiSettingsRequestSchema.safeParse({ ...parsed, model: 'gpt' }).success).toBe(false);
  });
});

describe('proposals', () => {
  it('accept a clean receipt proposal', () => {
    expect(aiProposalSchema.parse(receipt)).toEqual(receipt);
  });

  it('refuse floats, zero amounts, control characters and impossible dates', () => {
    for (const change of [
      { grossCents: 47.6 },
      { grossCents: 0 },
      { counterpartyName: 'Papierhaus\u0000Nord' },
      { counterpartyName: 'Papierhaus\nNord' },
      { number: 'x'.repeat(101) },
      { receiptDate: '2027-02-30' },
      { items: [{ description: 'Papier', amountCents: -1, categoryId: ID }] },
    ]) {
      expect(receiptProposalSchema.safeParse({ ...receipt, ...change }).success).toBe(false);
    }
  });

  it('let a mail text keep its lines but no other control character', () => {
    const text = {
      kind: 'text',
      subject: 'Rechnung {{document.number}}',
      body: 'Hallo,\n\nanbei.',
    };
    expect(textProposalSchema.parse(text)).toEqual(text);
    expect(textProposalSchema.safeParse({ ...text, body: 'Hallo\u0007' }).success).toBe(false);
    expect(textProposalSchema.safeParse({ ...text, subject: 'Zeile\nZwei' }).success).toBe(false);
  });
});
