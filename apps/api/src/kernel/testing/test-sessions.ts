// A SessionResolver for tests: sessions are handed out in-process and presented with a header.
// Never wired into main.ts – the real resolver (better-auth) arrives with the sign-in.
import { randomUUID } from 'node:crypto';
import type { ResolvedSession, SessionResolver } from '../contract.ts';

export const TEST_SESSION_HEADER = 'x-test-session';

export interface TestSessions extends SessionResolver {
  /** Creates a session and returns the token to send in `x-test-session`. */
  signIn(session: Pick<ResolvedSession, 'userId'> & Partial<ResolvedSession>): string;
  signOut(token: string): void;
}

export function createTestSessions(now: () => Date = () => new Date()): TestSessions {
  const sessions = new Map<string, ResolvedSession>();
  return {
    resolve: (request) => {
      const token = request.headers.get(TEST_SESSION_HEADER);
      return Promise.resolve(token ? (sessions.get(token) ?? null) : null);
    },
    signIn: (session) => {
      const token = randomUUID();
      sessions.set(token, {
        sessionId: randomUUID(),
        isInstanceAdmin: false,
        twoFactorVerified: true,
        activeWorkspaceId: undefined,
        authenticatedAt: now(),
        ...session,
      });
      return token;
    },
    signOut: (token) => {
      sessions.delete(token);
    },
  };
}
