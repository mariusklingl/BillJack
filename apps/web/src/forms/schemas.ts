// Form schemas of the pages. They are the schemas of packages/contracts or built from them
// (`pick`, `extend`) – a rule such as "at least 12 characters" lives in exactly one place. Only
// what the interface adds on its own is written here: the repeated password and the spaces
// people type in a six-digit code.
import {
  acceptInvitationRequestSchema,
  changePasswordRequestSchema,
  forgotPasswordRequestSchema,
  reauthRequestSchema,
  recoveryCodeRequestSchema,
  renewRecoveryCodesRequestSchema,
  resetPasswordRequestSchema,
  setupRequestSchema,
  signInRequestSchema,
  totpCodeRequestSchema,
  twoFactorSetupRequestSchema,
} from '@billjack/contracts';
import { z } from 'zod';

/** "418 273" is accepted: spaces are dropped before the contract's six-digit rule applies. */
const spacedCode = z
  .string()
  .transform((value) => value.replace(/\s+/g, ''))
  .pipe(totpCodeRequestSchema.shape.code);

/** The repeated password has to equal the new one; the problem is reported on the later field. */
const MISMATCH = { path: ['repeat'] };

export const signInFormSchema = signInRequestSchema;
export const codeFormSchema = z.object({ code: spacedCode });
export const recoveryFormSchema = recoveryCodeRequestSchema;
export const forgotFormSchema = forgotPasswordRequestSchema;
export const twoFactorPasswordFormSchema = twoFactorSetupRequestSchema;

export const resetFormSchema = z
  .object({
    newPassword: resetPasswordRequestSchema.shape.newPassword,
    repeat: z.string().min(1),
  })
  .refine((value) => value.newPassword === value.repeat, MISMATCH);

export const setupFormSchema = setupRequestSchema
  .extend({
    setupToken: z.string().min(1).max(200),
    repeat: z.string().min(1),
  })
  .refine((value) => value.password === value.repeat, MISMATCH);

export const invitationFormSchema = acceptInvitationRequestSchema;

export const reauthFormSchema = z.object({
  password: reauthRequestSchema.shape.password,
  code: spacedCode,
});

export const changePasswordFormSchema = changePasswordRequestSchema
  .extend({ repeat: z.string().min(1) })
  .refine((value) => value.newPassword === value.repeat, MISMATCH);

export const renewCodesFormSchema = renewRecoveryCodesRequestSchema;
