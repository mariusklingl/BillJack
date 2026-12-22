import { describe, expect, it } from 'vitest';
import {
  readPeriodSearch,
  readQueueSearch,
  writePeriodSearch,
  writeQueueSearch,
} from './search-params.ts';

describe('queue address', () => {
  it('falls back to the open tab for anything unknown', () => {
    expect(readQueueSearch({ tab: 'x', account: 1, tx: 'no-id', q: 5 })).toEqual({
      tab: 'open',
      account: null,
      q: '',
      tx: null,
    });
  });

  it('writes only what differs from the default', () => {
    expect(writeQueueSearch(readQueueSearch({}))).toEqual({});
    expect(writeQueueSearch(readQueueSearch({ tab: 'ignored', q: 'miete' }))).toEqual({
      tab: 'ignored',
      q: 'miete',
    });
  });
});

describe('period address', () => {
  it('reads only real days and the receipts list', () => {
    expect(readPeriodSearch({ list: 'receipts', from: '2027-01-01', to: '2027-02-30' })).toEqual({
      list: 'receipts',
      from: '2027-01-01',
      to: null,
    });
    expect(writePeriodSearch(readPeriodSearch({}))).toEqual({});
  });
});
