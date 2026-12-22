// Request and response shapes of the sign-in, second-factor and password routes
// (`/api/v1/auth/*`, `/api/v1/session/*`, `/api/v1/setup`). No token or session ID ever appears
// in a response body – the session lives in an HttpOnly cookie.
import { z } from 'zod';

const email = z.email().max(254);
/** Any length when checking a password; the length rules apply when one is set. */
const passwordToCheck = z.string().min(1).max(200);
const newPassword = z.string().min(12).max(200);

/** `POST /api/v1/auth/sign-in` */
export const signInRequestSchema = z.object({ email, password: passwordToCheck });

/**
 * Where the sign-in continues:
 * - `two_factor`: enter the code of the authenticator app (or a recovery code),
 * - `two_factor_setup`: the account has no second factor yet – set it up now,
 * - `done`: signed in.
 */
export const authStepResponseSchema = z.object({
  next: z.enum(['two_factor', 'two_factor_setup', 'done']),
});
export type AuthStepResponse = z.infer<typeof authStepResponseSchema>;

/** `POST /api/v1/auth/sign-in/two-factor`, `…/two-factor/confirm` – a code from the app. */
export const totpCodeRequestSchema = z.object({ code: z.string().regex(/^\d{6}$/) });

/** `POST /api/v1/auth/sign-in/recovery-code` – one of the recovery codes, usable once. */
export const recoveryCodeRequestSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{5}-?[A-Za-z0-9]{5}$/),
});

/** `POST /api/v1/auth/two-factor/setup` */
export const twoFactorSetupRequestSchema = z.object({ password: passwordToCheck });

/** The secret as `otpauth://` URI (for the QR code) and the recovery codes – shown once. */
export const twoFactorSetupResponseSchema = z.object({
  totpUri: z.string().startsWith('otpauth://'),
  recoveryCodes: z.array(z.string()),
});

/** `POST /api/v1/auth/password/forgot` – the answer is the same whether the account exists. */
export const forgotPasswordRequestSchema = z.object({ email });

/** `POST /api/v1/auth/password/reset` – the token from the link in the mail. */
export const resetPasswordRequestSchema = z.object({
  token: z.string().min(16).max(200),
  newPassword,
});

/** `POST /api/v1/session/reauth` – confirms password and second factor for sensitive actions. */
export const reauthRequestSchema = z.object({
  password: passwordToCheck,
  code: z.string().regex(/^\d{6}$/),
});

/** `POST /api/v1/session/password` */
export const changePasswordRequestSchema = z.object({
  currentPassword: passwordToCheck,
  newPassword,
});

/** `POST /api/v1/session/two-factor/recovery-codes` */
export const renewRecoveryCodesRequestSchema = z.object({ password: passwordToCheck });
export const recoveryCodesResponseSchema = z.object({ recoveryCodes: z.array(z.string()) });

/** `POST /api/v1/setup` – the value of `SETUP_TOKEN` travels in this header. */
export const SETUP_TOKEN_HEADER = 'X-Setup-Token';
