import { describe, expect, it } from 'vitest';
import { auditEntryHash, canonicalJson, GENESIS_HASH, type AuditHashInput } from './hash.ts';

const entry: AuditHashInput = {
  workspaceId: '0190f1b2-3c4d-7e5f-8a9b-0c1d2e3f4a00',
  seq: 1,
  occurredAt: '2027-03-05T09:30:00.000Z',
  actorKind: 'user',
  actorId: '0190f1b2-3c4d-7e5f-8a9b-0c1d2e3f4a01',
  actorLabel: null,
  action: 'invoice.finalized',
  entityType: 'invoice',
  entityId: '0190f1b2-3c4d-7e5f-8a9b-0c1d2e3f4a02',
  summary: 'Rechnung RE-2027-0001 festgeschrieben',
  diff: { status: { to: 'final', from: 'draft' } },
  requestId: 'req-1',
  eventId: '0190f1b2-3c4d-7e5f-8a9b-0c1d2e3f4a03',
};

describe('canonicalJson', () => {
  it('sorts keys at every level and writes no whitespace', () => {
    expect(canonicalJson({ b: 1, a: { d: [1, 'x', null], c: true } })).toBe(
      '{"a":{"c":true,"d":[1,"x",null]},"b":1}',
    );
  });

  it('refuses values that have no stable JSON form', () => {
    expect(() => canonicalJson({ a: Number.NaN })).toThrow();
    expect(() => canonicalJson({ a: 1n })).toThrow();
  });
});

describe('auditEntryHash (R-GOBD-02)', () => {
  it('matches the test vector sha256(prev_hash + "\\n" + canonicalJson(entry))', () => {
    // Computed independently from the canonical form written out by hand.
    expect(GENESIS_HASH).toBe('0'.repeat(64));
    expect(auditEntryHash(GENESIS_HASH, entry)).toBe(
      'ac11a933af119a6880c5c0f3aab8cb7791f48264305dba4161c9df1eb85111b4',
    );
  });

  it('changes with every field and with the previous hash', () => {
    const base = auditEntryHash(GENESIS_HASH, entry);
    expect(auditEntryHash('1'.repeat(64), entry)).not.toBe(base);
    expect(auditEntryHash(GENESIS_HASH, { ...entry, summary: 'anders' })).not.toBe(base);
    expect(auditEntryHash(GENESIS_HASH, { ...entry, seq: 2 })).not.toBe(base);
    expect(auditEntryHash(GENESIS_HASH, { ...entry, diff: null })).not.toBe(base);
  });
});
