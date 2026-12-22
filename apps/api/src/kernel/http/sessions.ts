// A resolver for processes and tools without sign-in. The real resolver (better-auth, cookies,
// second factor) is `createAuthSessionResolver` in kernel/auth/session-resolver.ts.
import type { SessionResolver } from '../contract.ts';

/** Resolves no session at all: every route except the public ones answers 401. */
export const signedOutResolver: SessionResolver = {
  resolve: () => Promise.resolve(null),
};
