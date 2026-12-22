// Things the sign-in steps hand to each other that must NOT go into storage: kept in this
// module's memory only, gone with the tab. A secret is held until it is used once, then dropped.

type Memory = {
  email: string | null;
  /** The password typed at sign-in, kept until the second-factor set-up has used it. */
  password: string | null;
  /** Recovery codes of the set-up, shown once after the confirmation. */
  recoveryCodes: readonly string[] | null;
  /** The key of the QR code (otpauth URI), needed while the set-up page is open. */
  totpUri: string | null;
};

const memory: Memory = { email: null, password: null, recoveryCodes: null, totpUri: null };

export const authMemory = {
  rememberEmail(email: string): void {
    memory.email = email;
  },
  email: (): string | null => memory.email,

  holdPassword(password: string): void {
    memory.password = password;
  },
  /** Hands the password out once and forgets it. */
  takePassword(): string | null {
    const value = memory.password;
    memory.password = null;
    return value;
  },

  holdSetup(totpUri: string, recoveryCodes: readonly string[]): void {
    memory.totpUri = totpUri;
    memory.recoveryCodes = recoveryCodes;
  },
  totpUri: (): string | null => memory.totpUri,
  recoveryCodes: (): readonly string[] | null => memory.recoveryCodes,
  dropSetup(): void {
    memory.totpUri = null;
    memory.recoveryCodes = null;
  },

  /** Sign-out and expiry: nothing of the last person stays. */
  clearAll(): void {
    memory.email = null;
    memory.password = null;
    memory.totpUri = null;
    memory.recoveryCodes = null;
  },
};
