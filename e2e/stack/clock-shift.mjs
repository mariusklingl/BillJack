// Preloaded into the worker of the end-to-end stack (`node --import …`): moves the worker's clock
// by the number of milliseconds a test writes into the offset file – "the clock is set forward"
// (the API keeps the real time). Only `new Date()` and `Date.now()` are shifted, nothing else.
import { readFileSync } from 'node:fs';

const file = process.env['E2E_CLOCK_OFFSET_FILE'];
if (file) {
  const RealDate = Date;
  let cached = 0;
  let readAt = 0;
  const offset = () => {
    const at = RealDate.now();
    if (at - readAt > 100) {
      readAt = at;
      try {
        cached = Number(readFileSync(file, 'utf8').trim()) || 0;
      } catch {
        cached = 0;
      }
    }
    return cached;
  };
  class ShiftedDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(RealDate.now() + offset());
      else super(...args);
    }
    static now() {
      return RealDate.now() + offset();
    }
  }
  globalThis.Date = ShiftedDate;
}
