// The `test` of the flow files: every flow fails on a `console.error` of the page
// and on an unexpected answer ≥ 400 from the API. A flow that provokes an error on purpose
// declares it with `expectResponse(status, /path/)` (and `expectConsole(/text/)` for the matching
// browser message – the browser logs every failed request as "Failed to load resource").
import { expect, test as base } from '@playwright/test';

type Allowed = { status: number; path: RegExp };

export type Guard = {
  /** The flow expects this answer (once or more); it does not fail the flow. */
  expectResponse(status: number, path: RegExp): void;
  /** The flow expects a console error with this text. */
  expectConsole(text: RegExp): void;
};

export const test = base.extend<{ guard: Guard }>({
  guard: [
    async ({ context }, use) => {
      const consoleErrors: string[] = [];
      const failed: { status: number; method: string; path: string; code: string }[] = [];
      const reading: Promise<void>[] = [];
      const allowedResponses: Allowed[] = [];
      const allowedConsole: RegExp[] = [];

      // The API limits every address to 600 requests a minute (a fixed window). The journeys are
      // faster than people: an answer 429 is waited out and the call repeated – it was not
      // processed. Only a call that stays refused shows up below.
      await context.route(/\/api\/v1\//, async (route) => {
        try {
          let response = await route.fetch();
          // (The probe mail has a limit of its own, one a minute, which a journey tests: not waited out.)
          const own = /\/digest\/probe$/.test(new URL(route.request().url()).pathname);
          for (let attempt = 0; attempt < 3 && response.status() === 429 && !own; attempt += 1) {
            const wait = Number(response.headers()['retry-after'] ?? '5');
            await new Promise((done) => setTimeout(done, Math.min(Math.max(wait, 1), 61) * 1000));
            response = await route.fetch();
          }
          await route.fulfill({ response });
        } catch {
          // The page or the test ended while the call was on its way: nobody waits for the answer.
        }
      });

      context.on('console', (message) => {
        if (message.type() !== 'error') return;
        const text = message.text();
        // A failed request is logged by the browser itself; the response check below names it.
        if (/Failed to load resource/.test(text)) return;
        consoleErrors.push(text);
      });
      context.on('response', (response) => {
        const url = new URL(response.url());
        if (!url.pathname.startsWith('/api/')) return;
        if (response.status() < 400) return;
        // The error code of the body tells which rule answered (the bodies carry no personal data).
        reading.push(
          response.json().then(
            (body: unknown) => {
              const code = (body as { error?: { code?: unknown } } | null)?.error?.code;
              failed.push({
                status: response.status(),
                method: response.request().method(),
                path: url.pathname,
                code: typeof code === 'string' ? code : '',
              });
            },
            () => {
              failed.push({
                status: response.status(),
                method: response.request().method(),
                path: url.pathname,
                code: '',
              });
            },
          ),
        );
      });
      await use({
        expectResponse: (status, path) => allowedResponses.push({ status, path }),
        expectConsole: (text) => allowedConsole.push(text),
      });

      // Calls still on their way when the test ends are dropped (their answer has no reader).
      await context.unrouteAll({ behavior: 'ignoreErrors' });
      // (A body that cannot be read any more – the page is gone – must not hold the teardown.)
      await Promise.race([Promise.all(reading), new Promise((done) => setTimeout(done, 3_000))]);
      const unexpectedResponses = failed.filter(
        (entry) =>
          !allowedResponses.some(
            (allowed) => allowed.status === entry.status && allowed.path.test(entry.path),
          ),
      );
      const unexpectedConsole = consoleErrors.filter(
        (text) => !allowedConsole.some((allowed) => allowed.test(text)),
      );
      expect(
        unexpectedResponses.map(
          (entry) =>
            `${entry.method} ${entry.path} → ${entry.status}${entry.code ? ` (${entry.code})` : ''}`,
        ),
        'unexpected answers ≥ 400 from the API',
      ).toEqual([]);
      expect(unexpectedConsole, 'console.error of the page').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
