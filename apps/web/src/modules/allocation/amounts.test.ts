import { describe, expect, it } from 'vitest';
import { restOfLine, splitLine, sumOf, writeoffOffer } from './amounts.ts';

describe('splitLine (R-ZUO-02: never more than is open)', () => {
  it('gives each document its open amount while the line lasts', () => {
    const targets = [
      { id: 'a', openCents: 5_000 },
      { id: 'b', openCents: 7_000 },
    ];
    expect(splitLine(12_000, targets)).toEqual({ a: 5_000, b: 7_000 });
  });

  it('gives the last document only a partial amount when the line runs out', () => {
    const targets = [
      { id: 'a', openCents: 5_000 },
      { id: 'b', openCents: 7_000 },
    ];
    expect(splitLine(8_000, targets)).toEqual({ a: 5_000, b: 3_000 });
  });

  it('gives nothing to documents after the line is used up', () => {
    expect(
      splitLine(100, [
        { id: 'a', openCents: 100 },
        { id: 'b', openCents: 50 },
      ]),
    ).toEqual({
      a: 100,
      b: 0,
    });
  });
});

describe('rest of the line', () => {
  it('is negative when the amounts are more than the line holds', () => {
    expect(restOfLine(1_000, { a: 600, b: 600 })).toBe(-200);
    expect(sumOf({ a: 600, b: 600 })).toBe(1_200);
  });
});

describe('writeoffOffer (R-ZUO-04)', () => {
  const target = [{ id: 'a', openCents: 10_000 }];
  it('offers the missing part up to the limit', () => {
    expect(writeoffOffer({ a: 9_991 }, target, 100)).toEqual({ targetId: 'a', restCents: 9 });
    expect(writeoffOffer({ a: 9_900 }, target, 100)).toEqual({ targetId: 'a', restCents: 100 });
  });
  it('offers nothing above the limit, without a rest or with the limit 0', () => {
    expect(writeoffOffer({ a: 9_899 }, target, 100)).toBeNull();
    expect(writeoffOffer({ a: 10_000 }, target, 100)).toBeNull();
    expect(writeoffOffer({ a: 9_991 }, target, 0)).toBeNull();
  });
  it('offers nothing for several documents', () => {
    expect(
      writeoffOffer(
        { a: 1, b: 1 },
        [
          { id: 'a', openCents: 2 },
          { id: 'b', openCents: 2 },
        ],
        100,
      ),
    ).toBeNull();
  });
});
