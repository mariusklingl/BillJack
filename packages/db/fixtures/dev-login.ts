// The development sign-in of every sample account – invented, public and only ever loaded into a
// development database (`pnpm db:seed` refuses NODE_ENV=production). Documented in `.env.example`.
// The second factor is set up on the first sign-in, as for every account.

export const DEV_PASSWORD = 'Nordlicht-Entwicklung-2027';

/** Argon2id (m=19456, t=2, p=1) of DEV_PASSWORD – what kernel/auth/passwords.ts produces. */
export const DEV_PASSWORD_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$1H+6sw5YEPV9vCAO11+JKw$tetAeLREE3C0eJhTbgucEQW4qx4dLOO714TNWFeNods';
