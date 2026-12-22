// Ports of the local test stacks. Several checkouts (git worktrees) can run their tests at the
// same time on one machine: give each its own E2E_PORT_OFFSET (10, 20, …).
const offset = Number(process.env['E2E_PORT_OFFSET'] ?? 0);

/** Web dev server of the gallery tests; a dev server that already runs there is reused. */
export const WEB_PORT = 5173 + offset;
/** Web dev server of the end-to-end tests; always started fresh, proxies to the test API. */
export const E2E_WEB_PORT = 5174 + offset;
export const E2E_API_PORT = 3100 + offset;
export const E2E_DB_PORT = 54329 + offset;
